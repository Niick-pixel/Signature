/*
  The browser checks, run on every push (npm run e2e, after npm run build).

  Seeds a synthetic journal into a temp folder, starts the built app on it and
  drives a real Chromium through what a person does: every screen opens with
  no error, in both navigation layouts; Stats fits the window with nothing
  spilling out of a tile; a stack flips one widget per flick; edit mode
  stacks and undoes; the deep dives open; the morning plan is the backtest builder.

  PW_CHROMIUM: a Chromium to use instead of Playwright's own download.
*/
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const PORT = Number(process.env.E2E_PORT ?? 3399);
const BASE = `http://localhost:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-e2e-'));
const env = { ...process.env, SIGNATURE_DATA_DIR: dir, SIGNATURE_MIGRATIONS_DIR: path.resolve('db/migrations') };

execFileSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', 'e2e/seed.mts'], { env, stdio: 'inherit' });
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], { env, stdio: 'ignore' });
const stop = () => { try { server.kill(); } catch { /* gone */ } fs.rmSync(dir, { recursive: true, force: true }); };
process.on('exit', stop);

for (let i = 0; ; i++) {
  try { if ((await fetch(`${BASE}/api/today?today=2026-01-01`)).status < 500) break; } catch { /* not up yet */ }
  if (i > 120) throw new Error('The app did not start.');
  await new Promise((r) => setTimeout(r, 500));
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const failures = [];
let passed = 0;
const only = process.env.E2E_ONLY;
/*
  E2E_PART=2/3: one of three runs that together do every check, each on its own journal (the release build runs them
  at the same time). Checks stay in order and a part begins at a named one, never between a check and the ones that
  use what it left behind (the Replay session, and the price days Cold Read deals from). Whatever comes after the last name is in the last part.
*/
const PART_STARTS = ['One filter: the Dashboard, Stats and the Calendar show the same rows, ', 'Replay data: empty at first, a fetched folder imported'];
const [part, parts] = (process.env.E2E_PART ?? '1/1').split('/').map(Number);
if (parts !== 1 && !(parts === PART_STARTS.length + 1 && part >= 1 && part <= parts)) throw new Error(`E2E_PART is ${process.env.E2E_PART}; it should read like 2/${PART_STARTS.length + 1}.`);
let at = 1;
async function check(name, fn) {
  if (name.startsWith(PART_STARTS[at - 1] ?? '\n')) at += 1;
  if (parts > 1 && at !== part) return;
  if (only && !only.split('|').some((o) => name.includes(o))) return;
  try { await fn(); passed += 1; console.log(`ok   ${name}`); }
  catch (e) { failures.push(name); console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').slice(0, process.env.E2E_FULL ? 40 : 8).join('\n     ')}`); }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

async function open(viewport = { width: 1440, height: 900 }, prefs = {}) {
  const ctx = await browser.newContext({ viewport });
  // The daily welcome is not what is being tested: today counts as already welcomed (its own check below).
  if (!prefs.__welcome) await ctx.addInitScript(() => { try { localStorage.setItem('signature:welcome-day', new Date().toLocaleDateString('en-CA')); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
  await page.goto(`${BASE}/dashboard`);
  // The morning check-in opens on a new day; it is not what is being tested.
  await page.evaluate((prefs) => {
    const k = 'signature:preferences';
    localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), ...prefs }));
  }, prefs);
  await page.locator('text=Skip today').click({ timeout: 3000 }).catch(() => {});
  return { page, errors };
}
const spills = (page) => page.evaluate(() => [...document.querySelectorAll('[data-tile]')].flatMap((t) => {
  const r = t.getBoundingClientRect(); const out = [];
  for (const el of t.querySelectorAll('*')) {
    if (el.closest('[data-scrollbox]') && el !== el.closest('[data-scrollbox]')) continue;
    const q = el.getBoundingClientRect();
    if (q.height && q.width && getComputedStyle(el).visibility !== 'hidden' && (q.bottom > r.bottom + 1 || q.right > r.right + 1 || q.top < r.top - 1 || q.left < r.left - 1)) out.push(t.dataset.tile);
  }
  return [...new Set(out)];
}));

const SCREENS = ['/dashboard', '/', '/analytics', '/analytics?tab=time', '/calendar', '/journal', '/path', '/study', '/prop', '/goals', '/consistency', '/playbook', '/trash', '/blind', '/day', '/review', '/executions', '/new'];

for (const nav of ['side', 'top']) {
  await check(`every screen opens without an error (${nav === 'side' ? 'side rail' : 'top tabs'})`, async () => {
    const { page, errors } = await open(undefined, { nav });
    for (const u of SCREENS) { await page.goto(`${BASE}${u}`); await page.waitForTimeout(700); }
    await page.context().close();
    expect(!errors.length, errors.join(' | '));
  });
}

/*
  The desktop app's window moves by its drag regions, and Electron gives a
  click inside one to the window even when a button is drawn over it. A
  browser ignores them, so this is the only place that would notice.
*/
const undraggable = () => {
  const drag = []; const free = [];
  for (const el of document.querySelectorAll('*')) {
    const v = getComputedStyle(el).getPropertyValue('app-region');
    if (v === 'drag') drag.push(el.getBoundingClientRect()); else if (v === 'no-drag') free.push(el.getBoundingClientRect());
  }
  const inside = (r, x, y) => r.width && r.height && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  const out = [];
  for (const el of document.querySelectorAll('button, a[href], [role="button"], input, select, textarea')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
    const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    if (document.elementFromPoint(x, y) !== el && !el.contains(document.elementFromPoint(x, y))) continue;
    if (drag.some((d) => inside(d, x, y)) && !free.some((f) => inside(f, x, y))) out.push(el.getAttribute('aria-label') || el.textContent.trim().slice(0, 30) || el.tagName);
  }
  return out;
};
for (const nav of ['side', 'top']) {
  await check(`${nav === 'side' ? 'side rail' : 'top tabs'}: no button sits in a window-drag region (the desktop app would swallow its clicks)`, async () => {
    const { page } = await open({ width: 1280, height: 720 }, { nav });
    const bad = [];
    for (const u of ['/dashboard', '/analytics', '/calendar', '/journal', '/study']) {
      await page.goto(`${BASE}${u}`); await page.waitForTimeout(600);
      bad.push(...(await page.evaluate(undraggable)).map((b) => `${u}: ${b}`));
    }
    await page.click('[aria-label="Settings"]'); await page.waitForTimeout(500);
    bad.push(...(await page.evaluate(undraggable)).map((b) => `settings open: ${b}`));
    await page.context().close();
    expect(!bad.length, bad.slice(0, 8).join(' | '));
  });
}

await check('side rail: the edge handle and Ctrl+B open and close it, the page following its width', async () => {
  const { page } = await open({ width: 1280, height: 720 }, { nav: 'side', railLabels: false });
  await page.goto(`${BASE}/analytics`); await page.waitForTimeout(600);
  const w = () => page.evaluate(() => ({ rail: Math.round(document.querySelector('[data-side-rail]').getBoundingClientRect().width), pad: parseFloat(getComputedStyle(document.body).paddingLeft) }));
  expect((await w()).rail === 64, 'starts as icons');
  await page.hover('[data-side-rail]');
  // Every frame's width, from before the click until it settles: a glide passes through widths in between,
  // a jump never does. (One sample at a fixed delay raced a slow runner, catching the rail before it had begun.)
  await page.evaluate(() => {
    const el = document.querySelector('[data-side-rail]'); const seen = []; const t0 = performance.now();
    window.__railFrames = seen;
    const tick = () => { seen.push(Math.round(el.getBoundingClientRect().width)); if (performance.now() - t0 < 2000 && seen[seen.length - 1] !== 184) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  await page.click('[data-rail-toggle]');
  await page.waitForFunction(() => window.__railFrames.at(-1) === 184, null, { timeout: 3000 }).catch(() => {});
  const frames = await page.evaluate(() => window.__railFrames);
  expect(frames.some((x) => x > 64 && x < 184), `it glides, not jumps (widths seen: ${[...new Set(frames)].join(', ')})`);
  await page.waitForTimeout(200); const wide = await w();
  expect(wide.rail === 184 && Math.round(wide.pad) === 184, `opens to 184px and the page follows: ${JSON.stringify(wide)}`);
  await page.mouse.move(900, 400); await page.keyboard.press('Control+b'); await page.waitForTimeout(600);
  expect((await w()).rail === 64, 'Ctrl+B closes it');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('signature:preferences')).railLabels);
  expect(saved === false, 'the choice is saved');
  await page.context().close();
});

for (const nav of ['side', 'top']) {
  await check(`${nav === 'side' ? 'side rail' : 'top tabs'}: New trade is in one place, the same on every screen`, async () => {
    const { page } = await open({ width: 1280, height: 720 }, { nav });
    const spots = new Set();
    for (const u of SCREENS.filter((u) => u !== '/new')) {
      await page.goto(`${BASE}${u}`); await page.waitForTimeout(500);
      const shown = await page.evaluate(() => [...document.querySelectorAll('a[href="/new"]')].filter((a) => a.getBoundingClientRect().width && a.textContent.includes('New trade') || a.matches('[data-new-trade]') && a.getBoundingClientRect().width)
        .map((a) => { const r = a.getBoundingClientRect(); return `${Math.round(r.left)},${Math.round(r.top)}`; }));
      expect(shown.length === 1, `${u}: ${shown.length} New trade buttons`);
      spots.add(shown[0]);
    }
    expect(spots.size === 1, `New trade moves between screens: ${[...spots].join(' ')}`);
    await page.locator('[data-new-trade]:visible').click(); await page.waitForURL(/\/new/, { timeout: 5000 });
    await page.context().close();
  });
}

await check('Full width (a setting; Centred is the default): every screen runs to the window edges beside the rail, the same 24px gutters', async () => {
  const { page } = await open({ width: 1920, height: 1000 }, { nav: 'side', railLabels: false, pageWidth: 'full' });
  const bad = [];
  for (const u of ['/dashboard', '/calendar', '/path', '/prop', '/review', '/executions']) {
    await page.goto(`${BASE}${u}`); await page.waitForTimeout(600);
    const r = await page.evaluate(() => {
      const main = document.querySelector('[data-titlebar-space]')?.nextElementSibling;
      // The Today panel docked on the right is part of the page (the content makes room for it).
      const cards = [...(main?.querySelectorAll('[data-card], .glass') ?? []), ...document.querySelectorAll('[data-today="open"]')].map((e) => e.getBoundingClientRect()).filter((x) => x.width > 40);
      return { right: Math.round(Math.max(0, ...cards.map((c) => c.right))), w: innerWidth };
    });
    if (r.w - r.right > 40) bad.push(`${u}: ends ${r.w - r.right}px short of the edge`);
  }
  await page.context().close();
  expect(!bad.length, bad.join(' | '));
});

await check('Centred (Settings → Page width): every screen sits in one of the two page widths, centred in the space beside the rail', async () => {
  const { page } = await open({ width: 1920, height: 1000 }, { nav: 'side', railLabels: false, pageWidth: 'centred' });
  const bad = [];
  for (const u of SCREENS) {
    await page.goto(`${BASE}${u}`); await page.waitForTimeout(600);
    const r = await page.evaluate(() => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const want = { wide: 104 * rem, read: 72 * rem, form: (innerWidth >= 96 * rem ? 132 : 96) * rem };
      const cols = [...document.querySelectorAll('div')].filter((el) => {
        const mw = parseFloat(getComputedStyle(el).maxWidth);
        return (mw === want.wide || mw === want.read || (location.pathname === '/new' && mw === want.form)) && el.getBoundingClientRect().width > 0 && !el.closest('[role=dialog]');
      });
      if (!cols.length) return { none: true };
      const el = cols[0]; const c = el.getBoundingClientRect(); const box = el.parentElement.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(el.parentElement).paddingLeft) - parseFloat(getComputedStyle(el.parentElement).paddingRight);
      return { off: Math.round((c.left + c.right) / 2 - ((box.left + box.right) / 2 + pad / 2)), w: Math.round(c.width) };
    });
    if (r.none) bad.push(`${u}: no page column`); else if (Math.abs(r.off) > 2) bad.push(`${u}: ${r.off}px off centre`);
  }
  await page.context().close();
  expect(!bad.length, bad.join(' | '));
});

await check('Trades: "Discuss these trades with Claude" downloads exactly the trades on screen', async () => {
  const { page } = await open({ width: 1440, height: 900 }, { nav: 'side' });
  await page.goto(`${BASE}/`); await page.waitForTimeout(900);
  const shown = Number((await page.locator('[data-library-count]').innerText()).match(/^(\d+)/)[1]);
  await page.locator('[data-review-export]:visible').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByText('Document only').click()]);
  const md = fs.readFileSync(await dl.path(), 'utf8');
  expect(/\.md$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  const sections = (md.match(/^### \d{4}-\d{2}-\d{2} /gm) ?? []).length;
  expect(/^# Trades/.test(md) && sections === shown, `${sections} trades written, ${shown} on screen`);
  await page.context().close();
});

await check('Dashboard: the four figures, the daily curve, the score with its scale, the process heatmap', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'side' });
  await page.goto(`${BASE}/dashboard`); await page.waitForTimeout(1500);
  for (const sel of ['[data-dash-hero] [data-dash-spark]', '[data-dash-tile="winrate"] [data-dash-gauge]', '[data-dash-tile="pf"] [data-dash-pf-ring]',
    '[data-dash-tile="ratio"] [data-dash-ratio]', '[data-dash-curve] svg', '[data-dash-radar]', '[data-dash-scale]', '[data-dash-raise]', '[data-dash-heatmap]', '[data-dash-today-rings]']) {
    expect(await page.locator(sel).count() > 0, `missing ${sel}`);
  }
  const cells = await page.locator('[data-heat-day]').count();
  expect(cells === 60, `12 weeks × 5 days, got ${cells}`);
  const scroll = await page.evaluate(() => { const s = document.querySelector('.signature-enter'); return s ? s.scrollHeight - s.clientHeight : 0; });
  expect(scroll <= 1, `the Dashboard still fits the window (${scroll}px over)`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('New trade is as wide over a page as on its own page (Start fresh loads /new)', async () => {
  const { page } = await open({ width: 1920, height: 1080 }, { nav: 'side' });
  const formW = () => page.evaluate(() => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const want = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--page-form')) * rem;
    const f = [...document.querySelectorAll('div')].find((x) => parseFloat(getComputedStyle(x).maxWidth) === want && x.getBoundingClientRect().width > 0);
    return f ? Math.round(f.getBoundingClientRect().width) : 0;
  });
  await page.goto(`${BASE}/dashboard`); await page.waitForTimeout(800);
  await page.locator('[data-new-trade]:visible').click(); await page.waitForURL(/\/new/); await page.waitForTimeout(1200);
  const sheet = await formW();
  await page.goto(`${BASE}/new`); await page.waitForTimeout(1200);
  const own = await formW();
  // The sheet covers the rail; the page sits beside it. Otherwise the same width.
  const rail = await page.evaluate(() => Math.round(document.querySelector('[data-side-rail]')?.getBoundingClientRect().width ?? 0));
  expect(sheet > 0 && own > 0 && Math.abs(sheet - own) <= rail + 2, `over a page ${sheet}px, on its own ${own}px (rail ${rail}px)`);
  await page.context().close();
});

await check('side rail: every screen has one 44px title bar, its header inside it, nothing spilling out', async () => {
  const { page } = await open({ width: 1280, height: 720 }, { nav: 'side' });
  for (const u of ['/dashboard', '/analytics', '/analytics?tab=time', '/calendar', '/journal', '/path', '/study', '/goals', '/trash']) {
    await page.goto(`${BASE}${u}`); await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const slot = document.querySelector('[data-title-slot]'); const s = slot.getBoundingClientRect();
      return { h: Math.round(document.querySelector('header.titlebar-drag').getBoundingClientRect().height), kids: slot.children.length,
        over: [...slot.querySelectorAll('*')].filter((e) => { const q = e.getBoundingClientRect(); return q.width && (q.right > s.right + 1 || q.left < s.left - 1); }).length,
        h1: [...document.querySelectorAll('h1')].filter((e) => e.getBoundingClientRect().height > 0).length };
    });
    expect(r.h === 44 && r.kids === 1 && r.over === 0 && r.h1 === 0, `${u}: ${JSON.stringify(r)}`);
  }
  await page.context().close();
});

await check('top tabs: each screen keeps its own title, the title bar holds none', async () => {
  const { page } = await open(undefined, { nav: 'top' });
  for (const u of ['/dashboard', '/analytics', '/calendar', '/journal']) {
    await page.goto(`${BASE}${u}`); await page.waitForTimeout(900);
    const r = await page.evaluate(() => ({ kids: document.querySelector('[data-title-slot]').children.length, rail: !!document.querySelector('[data-side-rail]')?.getBoundingClientRect().width,
      h1: [...document.querySelectorAll('h1')].filter((e) => e.getBoundingClientRect().height > 0).length }));
    expect(r.kids === 0 && !r.rail && r.h1 === 1, `${u}: ${JSON.stringify(r)}`);
  }
  await page.context().close();
});

for (const [w, h] of [[1280, 720], [1440, 900], [1920, 1080]]) {
  await check(`Stats fits ${w}×${h}: no page scroll, no tile below the fold, nothing spilling`, async () => {
    const { page } = await open({ width: w, height: h });
    for (const src of ['real', 'backtest', 'all']) {
      await page.goto(`${BASE}/analytics?src=${src}`); await page.waitForSelector('[data-tile]'); await page.waitForTimeout(900);
      const r = await page.evaluate(() => ({ scroll: document.scrollingElement.scrollHeight - innerHeight,
        below: [...document.querySelectorAll('[data-tile]')].filter((t) => t.getBoundingClientRect().bottom > innerHeight + 1).length }));
      const sp = await spills(page);
      expect(r.scroll <= 0 && r.below === 0 && sp.length === 0, `${src}: ${JSON.stringify({ ...r, spills: sp })}`);
    }
    await page.context().close();
  });
}

await check('a stack flips exactly one widget per flick, and stops at its end', async () => {
  const { page } = await open();
  await page.goto(`${BASE}/analytics`); await page.waitForSelector('[data-tile="st-edge"]'); await page.waitForTimeout(600);
  const at = () => page.locator('[data-tile="st-edge"]').getAttribute('data-stack-index');
  const flick = (d) => page.evaluate((d) => { for (let i = 0; i < 6; i++) document.querySelector('[data-tile="st-edge"]').dispatchEvent(new WheelEvent('wheel', { deltaY: d, bubbles: true, cancelable: true })); }, d);
  expect(await at() === '0', 'starts on the first');
  await flick(40); await page.waitForTimeout(700);
  expect(await at() === '1', `one spin of the wheel moved to ${await at()}, not 1`);
  await flick(-40); await page.waitForTimeout(700);
  expect(await at() === '0', 'back to the first');
  await page.context().close();
});

await check('edit mode: stacking past five is refused, a delete is undone, and it is saved', async () => {
  const { page, errors } = await open();
  await page.goto(`${BASE}/analytics`); await page.waitForSelector('[data-tile]'); await page.waitForTimeout(600);
  await page.click('[data-edit]');
  const tiles = () => page.locator('[data-tile]').count();
  const n = await tiles();
  await page.click('[data-tile="st-trend"] [data-tile-remove]'); await page.waitForTimeout(400);
  expect(await tiles() === n - 1, 'the tile was removed');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(600);
  expect(await tiles() === n, 'undo brought it back');
  await page.click('[data-done]'); await page.waitForTimeout(900);
  await page.reload(); await page.waitForSelector('[data-tile]');
  expect(await tiles() === n, 'the same board after a reload');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('deep dives: the old Reports links open on your board in Analytics', async () => {
  const { page, errors } = await open();
  for (const [u, id] of [['/reports?tab=fees', 'report-fees'], ['/reports?tab=heatmap', 'report-heatmap']]) {
    await page.goto(`${BASE}${u}`); await page.waitForSelector('[data-open-widget]');
    expect(await page.locator('[data-open-widget]').getAttribute('data-open-widget') === id, `${u} opened ${id}`);
  }
  await page.keyboard.press('Escape'); await page.waitForTimeout(900);
  expect(await page.locator('[data-open-widget]').count() === 0, 'Escape closes it');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('deep dives: one opened from a link stays open when the saved filter is not the board\'s own, and Escape closes it for good', async () => {
  for (const dashWorld of ['backtest', 'all', 'real']) {
    const { page, errors } = await open(undefined, { dashWorld });
    await page.goto(`${BASE}/analytics?tab=overview&open=report-heatmap`); await page.waitForSelector('[data-open-widget]');
    await page.waitForTimeout(1500);
    expect(await page.locator('[data-open-widget=report-heatmap]').count() === 1, `still open with the filter on ${dashWorld}: ${page.url()}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-open-widget]', { state: 'detached', timeout: 5000 });
    await page.waitForTimeout(1000);
    expect(await page.locator('[data-open-widget]').count() === 0, `stays closed with the filter on ${dashWorld}`);
    await page.context().close();
    expect(!errors.length, errors.join(' | '));
  }
});

await check('Analytics: Overview is your board, Time is a tab to read; tabs by click and arrow, there and back; old tab and Stats links land on the board', async () => {
  // The saved filter reads real and backtests: an address without ?src= must not overwrite it with a guess.
  const { page, errors } = await open(undefined, { dashWorld: 'all' });
  await page.goto(`${BASE}/analytics`); await page.waitForSelector('[data-stats-board] [data-tile]');
  await page.waitForURL(/[?&]src=all/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('signature:preferences') || '{}').dashWorld) === 'all', 'the saved filter kept');
  expect(await page.locator('[data-hub-tab]').count() === 2, 'two tabs: Overview and Time');
  expect(await page.locator('[data-hub-tab][aria-selected="true"]:visible').getAttribute('data-hub-tab') === 'overview', 'Overview first');
  expect(await page.locator('[data-edit]:visible').count() === 1, 'Overview is your board: Edit board is on it');
  expect(await page.locator('a[href="/stats"]').count() === 0, 'no separate Stats tab any more');
  // Measured once the tab has settled (its tiles come up with a short entrance), and saying what overflowed if it does.
  let overflow = '';
  const fits = async () => {
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const g = document.querySelector('[data-analytics-hub] [data-grid]');
      return { doc: document.scrollingElement.scrollHeight - innerHeight, grid: g.scrollHeight - g.clientHeight, gridH: g.clientHeight };
    });
    overflow = JSON.stringify(r);
    return r.doc <= 1 && r.grid <= 1;
  };
  await page.click('[data-hub-tab="time"]');
  await page.waitForSelector('[data-analytics-hub="time"] [data-tile]');
  expect(/[?&]tab=time/.test(page.url()) && /[?&]src=all/.test(page.url()), `the address says so, the filter kept: ${page.url()}`);
  expect(await page.locator('[data-edit]').count() === 0, 'the fixed tabs are to read, not edit');
  expect(await fits(), `Time fits 1440×900 with no scroll: ${overflow}`);
  await page.locator('[data-hub-tab="time"]').focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForSelector('[data-stats-board] [data-tile]');
  await page.waitForURL(/[?&]tab=overview/);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-hub-tab')) === 'overview', 'the arrow moved focus with it');
  await page.goto(`${BASE}/analytics?tab=news`); await page.waitForSelector('[data-analytics-hub="time"] [data-tile]');
  expect(await fits(), `time fits: ${overflow}`);
  for (const old of ['risk', 'insights', 'psychology', 'habits', 'performance', 'tilt', 'whatif']) {
    await page.goto(`${BASE}/analytics?tab=${old}`); await page.waitForSelector('[data-stats-board] [data-tile]');
    expect(await page.locator('[data-hub-tab][aria-selected="true"]:visible').getAttribute('data-hub-tab') === 'overview', `?tab=${old} lands on Overview`);
  }
  await page.goto(`${BASE}/analytics?tab=time`); await page.waitForSelector('[data-analytics-hub="time"] [data-tile]');
  await page.click('[data-hub-tab="overview"]');
  await page.waitForSelector('[data-stats-board] [data-tile]');
  expect(/[?&]tab=overview/.test(page.url()), `back on the board: ${page.url()}`);
  // The old Stats address, with what it carried, lands on the board with the same things open.
  await page.goto(`${BASE}/stats?open=report-fees`); await page.waitForSelector('[data-open-widget]');
  expect(/\/analytics\?tab=overview/.test(page.url()) && await page.locator('[data-open-widget]').getAttribute('data-open-widget') === 'report-fees', `forwarded: ${page.url()}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Theme studio: L opens it; a starting point, an accent warning, a saved look, and Put it back', async () => {
  const { page, errors } = await open();
  const pref = (k) => page.evaluate((key) => JSON.parse(localStorage.getItem('signature:preferences') || '{}')[key], k);
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const before = await theme();
  await page.keyboard.press('l');
  await page.waitForSelector('[data-theme-studio]');
  expect(await page.evaluate(() => { const c = document.querySelector('[data-studio-controls]'); return c.scrollHeight <= c.clientHeight + 1; }), 'every part fits at 1440×900');
  await page.click('[data-studio-preset="night"]');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'nightfall');
  expect(await pref('glassStyle') === 'liquid' && await pref('font') === 'theme', 'the starting point set its glass and type');
  expect(await page.locator('[data-studio-preset="night"][aria-pressed="true"]').count() === 1, 'and is marked as on');
  await page.click('[aria-label="Accent Graphite"]');
  await page.waitForSelector('[data-studio-accent-warning]');
  expect(/Nightfall/.test(await page.locator('[data-studio-accent-warning]').innerText()), 'a dark accent on a dark theme is named as hard to see');
  expect((await page.locator('[data-studio-changed]').getAttribute('data-studio-changed')).split(',').includes('accent'), 'the header lists what changed');
  await page.fill('[aria-label="Look name"]', 'Evening review');
  await page.click('[data-studio-save]');
  await page.waitForSelector('[data-studio-look="Evening review"]');
  const saved = (await pref('looks')).find((l) => l.name === 'Evening review');
  expect(saved && saved.theme === 'nightfall' && saved.accent === '#3b3b3b' && saved.glass === 'liquid', `the look holds every part: ${JSON.stringify(saved)}`);
  expect(await page.locator('[data-studio-save]').isDisabled(), 'what is on screen is saved already: no second copy');
  await page.click('[data-studio-undo]');
  await page.waitForFunction((t) => document.documentElement.dataset.theme === t, before);
  expect(await pref('accent') === null, 'Put it back restored the accent');
  const left = await page.locator('[data-studio-changed]').getAttribute('data-studio-changed');
  expect(left === '', `nothing left to put back: ${left}`);
  // The saved look brings it all back in one click.
  await page.locator('[data-studio-look="Evening review"] button', { hasText: 'Put on' }).click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'nightfall');
  expect(await pref('accent') === '#3b3b3b', 'the look put the accent back on');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-theme-studio]', { state: 'detached' });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Copy for discussion: the week and the Trades list go on the clipboard as a short message, nowhere else', async () => {
  const { page, errors } = await open();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const sent = [];
  // blob: and data: are images made in this window (the glass maps), never a request off the machine.
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith(`blob:${BASE}/`) && !u.startsWith('data:')) sent.push(u); });
  // A week with trades in it: the seed's last trade.
  const lastDay = await page.evaluate(async () => (await (await fetch('/api/trades')).json()).map?.((t) => t.created_at?.slice(0, 10)).sort().pop() ?? null).catch(() => null);
  await page.goto(`${BASE}/review/week${lastDay ? `?week=${lastDay}` : ''}`);
  await page.waitForSelector('[data-copy-discussion="idle"]');
  await page.fill('[data-report-note]', 'Pasted straight from the box, before it saved.');
  await page.click('[data-copy-discussion]');
  await page.waitForSelector('[data-copy-discussion="copied"]');
  const week = await page.evaluate(() => navigator.clipboard.readText());
  expect(/^# My trading week: /.test(week), `a titled message: ${week.slice(0, 60)}`);
  expect(/## Numbers/.test(week) && /## What I would like to talk about/.test(week), 'numbers and the ask');
  expect(/Pasted straight from the box, before it saved\./.test(week), 'the paragraph as typed, not as last saved');
  expect(/Copied · \d+ trade/.test(await page.locator('[data-copy-discussion]').innerText()), 'the button says what it copied');

  await page.goto(`${BASE}/`);
  await page.waitForSelector('[data-library]');
  await page.click('[data-review-export]');
  await page.click('text=Copy as a message');
  await page.waitForFunction(() => /Copied · \d+ trade/.test(document.querySelector('[data-review-export]')?.textContent ?? ''));
  const list = await page.evaluate(() => navigator.clipboard.readText());
  expect(/^# \d+ trades? from my journal/.test(list), `the list as a message: ${list.slice(0, 60)}`);
  expect(/\| When \| Account \| Trade \|/.test(list), 'a line per trade');
  expect(!sent.length, `nothing left the machine: ${sent.join(', ')}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('the morning plan is the backtest builder: taps only, saved to the prep, and Today\'s plan opens next', async () => {
  const { page, errors } = await open();
  await page.click('text=Morning check-in');
  const tab = page.locator('[data-checkin-tab="chart"]');
  // A glass window opens as a drop (hidden for a beat while its glass is built): read it once it has landed.
  await tab.waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForFunction(() => !document.querySelector('[data-glass-drop]'), null, { timeout: 8000 });
  expect(/^Plan/.test((await tab.innerText()).trim()) && !/6\/6|\d\/6/.test(await tab.innerText()), `the tab is the plan, no step count: ${await tab.innerText()}`);
  await tab.click();
  await page.waitForSelector('[data-replay-builder="session"]');
  expect(await page.locator('[data-plan-kind="session"]').count() >= 1, 'marked as the live session plan');
  expect(await page.locator('[data-replay-builder="session"] textarea').count() === 0, 'no text boxes');
  const grp = (id) => page.locator(`[data-replay-builder="session"] [data-replay-group="${id}"]`);
  const tap = (id, o) => grp(id).locator(`[data-option="${o}"]`).first().click();
  await tap('h4', 'Bear'); await tap('h1', 'Yes');
  await grp('taken').locator('[data-option]').last().click();
  await tap('news', 'None'); await tap('open', 'Premium'); await tap('draw-side', 'Below');
  await grp('draw-level').locator('[data-option]').first().click();
  // No R anywhere in the builder: no rough R chips, no R field (the rules already set 1.5R or more).
  expect(await page.locator('[data-replay-builder="session"] input').count() === 0 && !/Rough R/i.test(await page.locator('[data-replay-builder="session"]').innerText()), 'no R field, no Rough R');
  expect(await page.locator('[data-read-strip]').count() === 1, 'the read strip');
  for (const k of ['a', 'b']) {
    await grp(`${k}-zones`).locator('[data-option]').first().click();
    await grp(`${k}-target`).locator('[data-option]').first().click();
    // Today's kill switches take several; the seven standing ones are always on.
    await grp(`${k}-kill`).locator('[data-option="Takes the other side\'s liquidity first"]').click();
    await grp(`${k}-kill`).locator('[data-option="1H closes against the bias"]').click();
  }
  expect(await page.locator('[data-summary-line]').first().innerText().then((t) => /Short/.test(t)), 'the scenario line reads the direction');
  const foot = await page.locator('[data-builder-footer]').innerText();
  expect(/Ready to lock/.test(foot), `every question answered: ${foot}`);
  await page.click('[data-lock-play]');
  // The next step without leaving: the plan read back, A and B a tap from a trade.
  await page.waitForSelector('[data-day-plan] [data-plan-pick="a"]', { timeout: 8000 });
  // The check-in's exit animation may still be running when Today's plan appears: wait for it to go.
  expect(await page.waitForSelector('[data-replay-builder]', { state: 'detached', timeout: 5000 }).then(() => true, () => false), 'the check-in closed');
  const day = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
  const prep = await page.evaluate(async (day) => (await (await fetch(`/api/prep?day=${day}`)).json()).prep, day);
  expect(prep.data.plan?.scenarios.a.kills.length === 2, `two kill switches kept: ${JSON.stringify(prep.data.plan?.scenarios.a.kills)}`);
  expect(prep.completed_at && prep.data.plan?.context.h4 === 'Bear' && prep.data.answers['htf.bias'] === 'Bearish' && prep.data.answers['plans.aDir'] === 'Short', JSON.stringify(prep.data.answers).slice(0, 240));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Today\'s plan: the morning\'s A and B, tappable, on the account picked — real accounts only', async () => {
  const { page, errors } = await open();
  await page.evaluate(() => window.dispatchEvent(new Event('signature:open-day-plan')));
  await page.waitForSelector('[data-day-plan] [data-plan-pick="a"]');
  const accounts = await page.locator('[data-day-plan-account] [data-option]').allTextContents();
  expect(JSON.stringify(accounts) === JSON.stringify(['Live', 'Demo', 'Eval', 'Funded']), `real accounts only: ${accounts}`);
  await page.click('[data-day-plan-account] [data-option="Live"]');
  await page.click('[data-day-plan] [data-plan-pick="a"]');
  await page.waitForSelector('[data-decide-step]');
  await page.waitForFunction(() => document.querySelector('[data-facts] [data-option="A"][aria-pressed="true"]'), null, { timeout: 8000 });
  expect(await page.locator('[data-context="account"] [data-option="Live"][aria-checked="true"]').count() === 1, 'on Live');
  expect(await page.locator('[data-facts] [data-option="Short"][aria-pressed="true"]').count() === 1, 'A\'s direction from the prep (bearish: A short)');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Cockpit: alone in its window — clock, countdowns, today against the rules, the plans a tap from Step 1', async () => {
  const { page, errors } = await open({ width: 380, height: 700 });
  await page.goto(`${BASE}/cockpit`);
  await page.waitForSelector('[data-cockpit-today]');
  expect(await page.locator('[data-cockpit-clock]').innerText() !== '', 'the clock runs');
  expect(await page.locator('[data-checkin-chip], [data-today-panel], [data-side-rail]').count() === 0, 'no app around it');
  expect(await page.locator('[data-cockpit-stat]').count() === 3, 'trades, losses, R today');
  if (await page.locator('[data-cockpit-skip]').count()) await page.click('[data-cockpit-skip]');
  // Compact by default, and it fits its small window: the next countdown, today, A and B.
  expect(await page.locator('[data-cockpit-compact]').count() === 1, 'compact first');
  await page.setViewportSize({ width: 280, height: 300 });
  await page.waitForSelector('[data-cockpit-compact] [data-cockpit-plan="a"]', { timeout: 8000 });
  const fits = await page.locator('[data-cockpit-compact]').evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
  expect(fits, 'the compact cockpit fits 280×300 without scrolling');
  // ▾: everything, the account to trade on included.
  await page.setViewportSize({ width: 380, height: 700 });
  await page.click('[data-cockpit-size]');
  // The morning prep (an earlier check) wrote the plans: A is a tap from Step 1 on the account picked.
  await page.waitForSelector('[data-cockpit-plans] [data-option="Eval"]', { timeout: 8000 });
  await page.click('[data-cockpit-plans] [data-option="Eval"]');
  await page.click('[data-cockpit-plan="a"]');
  await page.waitForSelector('[data-decide-step]');
  await page.waitForFunction(() => document.querySelector('[data-facts] [data-option="A"][aria-pressed="true"]'), null, { timeout: 8000 });
  expect(await page.locator('[data-context="account"] [data-option="Eval"][aria-checked="true"]').count() === 1, 'on Eval');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Filters: one chip and panel on Stats and the Dashboard; a token under the header lets a filter go', async () => {
  const { page, errors } = await open();
  for (const url of ['/analytics', '/dashboard']) {
    await page.goto(`${BASE}${url}`); await page.waitForSelector('[data-filter-chip]');
    expect(await page.locator('select').count() === 0 || url !== '/analytics', 'no dropdown on Analytics');
    await page.locator('[data-filter-chip]:visible').first().click();
    await page.waitForSelector('[data-filter-panel]');
    await page.locator('[data-filter-row="Period"] button', { hasText: '30 days' }).click();
    await page.waitForFunction(() => document.querySelector('[data-filter-chip]')?.getAttribute('data-filter-chip') === '1', null, { timeout: 8000 });
    await page.locator('[data-filter-chip]:visible').first().click();
    await page.waitForSelector('[data-active-filter="period"]');
    await page.click('[data-active-filter="period"]');
    await page.waitForFunction(() => document.querySelector('[data-filter-chip]')?.getAttribute('data-filter-chip') === '0', null, { timeout: 8000 });
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Dashboard: the pointer resting on the daily curve while the data shrinks (a new day, a filter) does not break the screen', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side', dashFilters: { period: 'all', sessions: [], dirs: [] } });
  await page.goto(`${BASE}/dashboard`);
  await page.locator('text=Skip today').click({ timeout: 3000 }).catch(() => {});
  // Open the filters first, then park the pointer on the curve's last point and switch the period from the
  // keyboard: the data reloads with fewer days while the pointer never moves (what a fresh morning does).
  await page.locator('[data-filter-chip]:visible').first().click();
  await page.waitForSelector('[data-filter-panel]');
  const curve = page.locator('[data-dash-curve] svg').first();
  await curve.waitFor();
  const box = await curve.boundingBox();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2);
  await page.locator('[data-filter-panel] button', { hasText: /^London$/ }).first().evaluate((el) => el.focus());
  const before = await page.locator('[data-dash-curve] path').first().getAttribute('d');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const after = await page.locator('[data-dash-curve] path').first().getAttribute('d').catch(() => '');
  expect(((after || '').match(/L/g) || []).length < (before.match(/L/g) || []).length, 'the curve has fewer days, still drawn');
  expect(await page.locator('text=This screen hit an error').count() === 0, 'no error screen');
  expect(!errors.length, errors.join(' | '));
  await page.context().close();
});

/* ───────────── Rubric v2: the two-step New trade ───────────── */

/** A locked replay day (a biased Long day), so backtests open straight on Step 1. */
const lockDay = () => fetch(`${BASE}/api/replay`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
  action: 'lock', replay_date: '2026-03-03', instrument: 'NQ',
  context: { h4: 'Bull', h1Agrees: true, overnight: 'Lows run', news: ['Data at 8:30 ET'], open: 'Discount', drawSide: 'Above', drawLevel: 'PDH/PDL' },
  scenarios: {
    a: { zones: ['PDL'], confirm: ['Sweep + iFVG close'], target: 'PDH/PDL', rr: '2+', kills: ['Opposing HTF gap forms'] },
    b: { zones: ['PDH'], confirm: ['CISD'], target: 'Session H/L', rr: '1.5–2', standingOnly: true },
  },
}) });
await lockDay();

async function openNewTrade(prefs = {}) {
  const { page, errors } = await open({ width: 1920, height: 1080 }, { nav: 'side', ...prefs });
  await page.evaluate(() => localStorage.setItem('signature.lastAccount', 'Backtest (FX Replay)'));
  await page.locator('[data-new-trade]:visible').click();
  await page.waitForSelector('[data-decide-step]');
  await windowSettled(page);
  return { page, errors };
}
/**
 * The New trade window has opened: with Liquid glass it opens as a drop (lib/glass/dropPlayer), and its
 * contents rise in after it lands, so a position measured before then is mid-animation.
 */
async function windowSettled(page) {
  await page.waitForFunction(() => {
    const s = document.querySelector('[data-sheet]');
    return s && !document.querySelector('[data-glass-drop]') && getComputedStyle(s).visibility === 'visible'
      && ![...s.children].some((c) => c.getAnimations().some((a) => a.playState === 'running'));
  }, null, { timeout: 10000 });
}
/** The answers no key covers by default: the gate (G), a planned R of 2R, and a target type. */
const pickTarget = async (page) => {
  await page.locator('[data-target-type] [data-option="PDH/PDL"]').click();
};
const gateAndR = async (page) => {
  await page.keyboard.press('g');
  await page.locator('[data-facts] button', { hasText: /^2R$/ }).click();
  await pickTarget(page);
};
const savedTrade = async (page) => page.evaluate(async () => {
  const list = await (await fetch('/api/trades?pending=1')).json();
  return list.filter((t) => t.rubric_version === 5).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
});

await check('Rubric v2: four rows, direction and scenario, and Take — keyboard only, inside 40 s', async () => {
  const { page, errors } = await openNewTrade();
  expect(await page.locator('[data-timer]').getAttribute('data-timer') === 'calm', 'the clock runs on a backtest');
  for (const k of ['2', '2', '1', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  expect(await page.locator('[data-grade]').getAttribute('data-grade') === 'A', 'seven of eight with scenario A is an A');
  expect(await page.locator('[data-gate="one"]').count() === 1, 'G answers the gate');
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step]');
  const t = await savedTrade(page);
  expect(t.decision === 'take' && t.decision_seconds < 40 && t.decision_limit === 40 && t.grade_letter === 'A' && t.outcome_at === null,
    `saved as decided: ${JSON.stringify({ d: t.decision, s: t.decision_seconds, g: t.grade_letter })}`);
  // Similar setups appear only now, in Step 2: one of the cards that turn over; a dot brings it forward.
  await page.click('[data-rotator-dot="similar"]');
  await page.waitForSelector('[data-similar]', { timeout: 5000 });
  expect(await page.locator('[data-similar]').count() === 1, 'similar setups appear only now, in Step 2');
  // Step 2 fits the window: nothing scrolls on a 1920×1080 screen.
  const fit = await page.evaluate(() => { const el = document.querySelector('[data-outcome-step]'); return Math.round(el.getBoundingClientRect().bottom) <= innerHeight; });
  expect(fit, 'Step 2 ends inside the window');
  // A replay day dated in the chart's year: one tap puts the trade on today's date, the time kept.
  const before = await page.inputValue('[data-when]');
  await page.click('[data-when-today]');
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  expect(await page.inputValue('[data-when]') === `${today}T${before.slice(11)}`, 'Today sets the date and keeps the time');
  expect(await page.locator('[data-when-today]').count() === 0, 'Today hides once the date is today');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Rubric v2: G answers the gate; more than one gap is No trade; Take waits on the gate and the planned R', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  for (const k of ['2', '2', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  expect(await page.locator('[data-decide-button="take"]').isDisabled(), 'Take waits on the gate and the planned R');
  await page.keyboard.press('g'); await page.keyboard.press('g');
  expect(await page.locator('[data-gate="many"]').count() === 1, 'G again: more than one');
  expect(await page.locator('[data-grade]').getAttribute('data-grade') === 'No trade', 'more than one gap is No trade');
  expect(/more than one gap/.test(await page.locator('[data-grade-reason]').innerText()), 'named in the badge');
  await page.keyboard.press('g');
  expect(await page.locator('[data-decide-button="take"]').isDisabled(), 'still waiting on the planned R');
  await page.locator('[data-facts] button', { hasText: /^2R$/ }).click();
  expect(await page.locator('[data-decide-button="take"]').isDisabled(), 'still waiting on the target type');
  await pickTarget(page);
  expect(!(await page.locator('[data-decide-button="take"]').isDisabled()), 'Take open');
  await page.keyboard.press('h'); await page.keyboard.press('h');
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step]');
  const t = await savedTrade(page);
  expect(t.singular_gap === true && t.htf_origin === '5m' && t.grade_letter === 'A+', JSON.stringify({ g: t.singular_gap, h: t.htf_origin, l: t.grade_letter }));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Rubric v2: keys typed faster than a render each land on the next row', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  // Four keydowns in one tick: no render in between (what a quick hand on a slow machine does).
  await page.evaluate(() => { for (const key of ['2', '1', '2', '0']) window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
  await page.waitForTimeout(300);
  const scores = await page.locator('[data-decide-step] [data-row]').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute('data-row'), e.getAttribute('data-score')])));
  expect(JSON.stringify(scores) === JSON.stringify({ row_sweep: '2', row_inversion: '1', row_path: '2', row_target: '0' }), JSON.stringify(scores));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Rubric v2: the clock runs out → a chime, nothing decided; Missed is logged by hand, with a hypothetical outcome waiting', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 10 });
  for (const k of ['2', '2']) await page.keyboard.press(k);
  await page.waitForSelector('[data-missed]', { timeout: 15000 });
  await page.waitForTimeout(1500);
  expect(await page.locator('[data-decide-step]').count() === 1, 'still on Step 1 after the clock');
  expect(/^\+\d/.test(await page.locator('[data-seconds]').innerText()), 'the clock counts on past the limit');
  for (const k of ['1', '2']) await page.keyboard.press(k);
  await page.keyboard.press('m');
  await page.waitForSelector('[data-outcome-step][data-decision="missed"]');
  expect(await page.locator('[data-hypothetical]').count() === 1, 'the hypothetical outcome is asked');
  const t = await savedTrade(page);
  expect(t.decision === 'missed' && t.decision_seconds > 10 && JSON.stringify(t.late_rows) === JSON.stringify(['row_path', 'row_target']),
    JSON.stringify({ d: t.decision, s: t.decision_seconds, late: t.late_rows }));
  // Step 2 refuses to finish without what it would have done.
  await page.click('[data-save-outcome]');
  expect(/what it would have done/.test(await page.locator('[data-outcome-step] [role="alert"]').innerText()), 'the hypothetical R is required');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Rubric v2: a Take after the clock is still a take, stored over time', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 10 });
  for (const k of ['2', '2', '1', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.waitForSelector('[data-missed]', { timeout: 15000 });
  expect(!(await page.locator('[data-decide-button="take"]').isDisabled()), 'Take stays available');
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step][data-decision="take"]');
  const t = await savedTrade(page);
  expect(t.decision === 'take' && t.decision_seconds >= 10 && t.decision_limit === 10, JSON.stringify({ d: t.decision, s: t.decision_seconds }));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Rubric v2: no dropdowns — target and entry are taps, account, instrument and session sit beside the strip', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  expect(await page.locator('[data-decide-step] [role="combobox"]').count() === 0, 'no dropdown on Step 1');
  await page.locator('[data-target-type] [data-option="HTF FVG 1H/4H"], [data-target-type] [data-option="HTF FVG (1H/4H)"]').first().click();
  expect(await page.locator('[data-target-type] [aria-pressed="true"]').count() === 1, 'one target picked');
  await page.locator('[data-entry-type] [data-option="CE of FVG"]').click();
  expect(await page.locator('[data-entry-type] [aria-pressed="true"][data-option="CE of FVG"]').count() === 1, 'entry picked');
  await page.locator('[data-context="instrument"] [data-option="MNQ"]').click();
  expect(await page.locator('[data-context="instrument"] [aria-checked="true"]').innerText() === 'MNQ', 'instrument tapped');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Rubric v2: Close shuts an untouched form, asks once something is entered; Step 1 locked after the decision', async () => {
  const { page } = await openNewTrade();
  await page.click('[data-close]');
  await page.waitForSelector('[data-decide-step]', { state: 'detached', timeout: 5000 });
  await page.locator('[data-new-trade]:visible').click();
  await page.waitForSelector('[data-decide-step]');
  expect((await page.locator('[data-context="session"] [aria-checked="true"]').innerText()).includes('NY AM'), 'session defaults to NY AM');
  await page.keyboard.press('2');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-close-dialog]');
  expect(await page.locator('[data-close-action="pass"]').count() === 0, 'no "save as passed" before the answers are in');
  await page.click('[data-close-action="keep"]');
  await page.waitForSelector('[data-close-dialog]', { state: 'detached', timeout: 3000 });
  expect(await page.locator('[data-decide-step]').count() === 1, 'kept deciding');
  // Take with answers missing: the missing ones are marked required and blink.
  await page.click('[data-decide-button="take"]', { force: true }).catch(() => {});
  expect(await page.locator('[data-required="true"]').count() >= 2, 'direction and scenario marked required');
  for (const k of ['2', '2', '2', 's', 'b']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('p');
  await page.waitForSelector('[data-outcome-step][data-decision="pass"]');
  const t = await savedTrade(page);
  // An edit that tries to change the rows keeps the locked ones.
  const res = await page.evaluate(async (t) => {
    const f = new FormData(); f.append('trade', JSON.stringify({ ...t, row_sweep: 0, would_be_r: -1, pass_reasons: ['Rubric said no trade'], outcome_at: new Date().toISOString(), explanation: 'E'.repeat(170), lesson: 'L'.repeat(170) }));
    const r = await fetch(`/api/trades/${t.id}`, { method: 'PUT', body: f });
    return { ok: r.ok, t: await r.json() };
  }, t);
  expect(res.ok && res.t.row_sweep === 2 && res.t.grade_letter === 'B', `Step 1 stays as locked: ${JSON.stringify({ ok: res.ok, sweep: res.t.row_sweep, g: res.t.grade_letter })}`);
  await page.context().close();
});

await check('Rubric v2: Step 2 goes back to a read-only Step 1, and Close offers to save what is written as unfinished', async () => {
  const { page, errors } = await openNewTrade();
  for (const k of ['2', '2', '1', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('p');
  await page.waitForSelector('[data-outcome-step]');
  await page.fill('[data-field="would-r"]', '1.5');
  await page.click('[data-back]');
  await page.waitForSelector('[data-locked-step1]');
  expect(await page.locator('[data-locked-step1] [data-row="row_path"][data-score="1"]').count() === 1, 'the locked rows are shown');
  await page.click('[data-forward]');
  expect(await page.inputValue('[data-field="would-r"]') === '1.5', 'what was typed in Step 2 is still there');
  await page.click('[data-close]');
  await page.waitForSelector('[data-close-dialog]');
  await page.click('[data-close-action="draft"]');
  await page.waitForSelector('[data-outcome-step]', { state: 'detached', timeout: 5000 });
  const t = await savedTrade(page);
  expect(t.would_be_r === 1.5 && !t.outcome_at, JSON.stringify({ w: t.would_be_r, at: t.outcome_at }));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Rubric v2: click outside asks; re-scoring a row keeps the focus sane; the locked Step 1 keeps its chart area', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  // Untouched: a click on the tint closes.
  await page.mouse.click(5, 600);
  await page.waitForSelector('[data-decide-step]', { state: 'detached', timeout: 5000 });
  await page.locator('[data-new-trade]:visible').click();
  await page.waitForSelector('[data-decide-step]');
  await page.keyboard.press('2');
  await page.mouse.click(5, 600);
  await page.waitForSelector('[data-close-dialog]');
  await page.click('[data-close-action="keep"]');
  await page.waitForSelector('[data-close-dialog]', { state: 'detached', timeout: 3000 });
  // Sweep scored by key; change Sweep by mouse: the focus goes to the next unscored row (Inversion), not past it.
  await page.locator('[data-row="row_sweep"] [data-pick="1"]').click();
  expect(await page.locator('[data-row="row_inversion"][data-focused]').count() === 1, 'focus on the next unscored row');
  await page.locator('[data-row="row_target"] [data-pick="2"]').click();
  expect(await page.locator('[data-row="row_inversion"][data-focused]').count() === 1, 'scoring a later row sends the focus back to the open one');
  for (const k of ['2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step]');
  // The result chart is added on Step 2 (saved at once); When and the account are put right here too.
  expect(await page.locator('[data-outcome-step] [role="combobox"]').count() === 0, 'no dropdown on Step 2');
  expect(await page.locator('[data-result-chart="empty"]').count() === 1, 'a result chart box on Step 2');
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 800; c.height = 500;
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'result.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  });
  await page.waitForSelector('[data-result-chart="saved"]', { timeout: 10000 });
  expect(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(await page.inputValue('[data-when]')), 'When shows the trade\'s date');
  expect(await page.locator('[data-outcome-step] [data-context="account"] [aria-checked="true"]').count() === 1, 'the account shows');
  await page.click('[data-back]');
  await page.waitForSelector('[data-locked-step1] [data-shot-slots]');
  const h = await page.locator('[data-locked-step1] [data-trade-charts]').evaluate((el) => el.getBoundingClientRect().height);
  expect(h > 200, `the chart area is there (${h}px)`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Rubric v2: the tag row — a tag and its mirror never together, the auto market tags follow Max R', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  for (const k of ['2', '2', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('t');
  await page.waitForSelector('[data-tags]');
  await page.click('[data-tag-grid="me"] [data-tag="Sized wrong"]');
  expect(await page.locator('[data-tag-grid="worked"] [data-tag="Sized correctly"][data-blocked]').count() === 1, 'the mirror is blocked');
  await page.click('[data-tag-grid="worked"] [data-tag="Sized correctly"]', { force: true });
  expect(await page.locator('[data-tag-note]').count() === 1, 'a short note says why');
  expect(await page.locator('[data-tag-grid="worked"] [data-tag="Sized correctly"][aria-pressed="true"]').count() === 0, 'not selected');
  // Max R 0.2 → "Failed immediately", lit and not tappable.
  await page.locator('[data-outcome-fields] button:has-text("Loss")').first().click();
  await page.fill('[data-field="mfe"]', '0.2');
  expect(await page.locator('[data-tag-grid="market"] [data-tag="Failed immediately"][aria-pressed="true"]').count() === 1, 'computed');
  expect(await page.locator('[data-tag-grid="market"] [data-tag="Failed immediately"]').isDisabled(), 'not tappable');
  // Three boxes, one height.
  const hs = await page.locator('[data-tag-grid]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(Math.max(...hs) - Math.min(...hs) <= 2, `same height: ${hs.join(', ')}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Rubric v2: a pass shows "Why I passed" instead of the tags; a reason is required; the second tap makes it main', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  for (const k of ['2', '2', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('p');
  await page.waitForSelector('[data-outcome-step][data-decision="pass"]');
  expect(await page.locator('[data-tags]').count() === 0, 'no tag groups on a pass');
  expect(await page.locator('[data-reasons]').count() === 1, 'the reasons instead');
  await page.fill('[data-field="would-r"]', '2');
  await page.locator('[data-outcome-step] textarea').first().fill('Waited and it ran without me.');
  await page.click('[data-save-outcome]');
  expect(/passed/.test(await page.locator('[data-outcome-step] [role="alert"]').innerText()), 'a reason is required');
  await page.click('[data-reason="Rubric said no trade"]');
  await page.click('[data-reason="Doubt or fear"]');
  await page.click('[data-reason="Doubt or fear"]');
  expect(await page.locator('[data-reason="Doubt or fear"][data-main]').count() === 1, 'second tap: main');
  await page.click('[data-save-outcome]');
  await page.waitForSelector('[data-outcome-step]', { state: 'detached', timeout: 5000 });
  const t = await page.evaluate(async () => (await (await fetch('/api/trades')).json()).filter((x) => x.rubric_version === 5 && x.decision === 'pass').pop());
  expect(t && t.pass_main_reason === 'Doubt or fear' && t.pass_reasons.length === 2 && t.mistake_tags.length === 0, JSON.stringify(t && { m: t.pass_main_reason, r: t.pass_reasons }));
  // The finished record counts in the sample the Path banner shows.
  const sum = await page.evaluate(async () => (await (await fetch('/api/path?summary=1')).json()));
  expect(sum.v2 && sum.v2.n >= 1, `the sample counts it: ${JSON.stringify(sum.v2)} · trade ${JSON.stringify(t && { at: t.outcome_at, d: t.decided_at, rg: t.regrade, v: t.rubric_version })}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Rubric v2: a taken trade with an honest re-grade, Step 2 written and saved, counts in the Graded sample', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  const before = await page.evaluate(async () => (await (await fetch('/api/path?summary=1')).json()).v2);
  for (const k of ['2', '2', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step][data-decision="take"]');
  const mid = await page.evaluate(async () => (await (await fetch('/api/path?summary=1')).json()).v2);
  await page.locator('[data-outcome-step] button', { hasText: /^Win$/ }).first().click();
  await page.fill('[data-field="r"]', '2');
  const areas = page.locator('[data-outcome-step] textarea');
  const long = 'Swept the low, inverted the gap and ran clean to the target. I waited for the close, entered on the retrace and held to the plan without touching the stop at all. ';
  await areas.nth(0).fill(long + long);
  await areas.nth(1).fill(long + long);
  // The honest re-grade used to drop the trade from the sample: "0 / 50" for a journal that reviews every trade.
  await page.locator('[data-outcome-step] button', { hasText: /^A-$/ }).first().click();
  await page.click('[data-save-outcome]');
  const gone = await page.waitForSelector('[data-outcome-step]', { state: 'detached', timeout: 6000 }).then(() => true, () => false);
  const alert = gone ? '' : await page.locator('[data-outcome-step] [role="alert"]').innerText().catch(() => '');
  expect(gone, `saved: ${alert}`);
  const after = await page.evaluate(async () => (await (await fetch('/api/path?summary=1')).json()).v2);
  const t = await page.evaluate(async () => (await (await fetch('/api/trades')).json()).filter((x) => x.rubric_version === 5 && x.decision === 'take').sort((a, b) => (a.decided_at < b.decided_at ? -1 : 1)).pop());
  const info = JSON.stringify({ before, mid, after, t: t && { at: t.outcome_at, d: t.decided_at, rg: t.regrade, e: t.step1_edited_at, o: t.outcome, s: t.status, ph: t.graded_post_hoc, acct: t.account } });
  expect(t && t.regrade === 'A-', `re-graded: ${t && t.regrade}`);
  expect(after.n === before.n + 1 && mid.pending === before.pending + 1 && after.pending === before.pending, info);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Replay plan: Step 1 shows the day\'s A and B above the chart; the matching card is outlined, never picked', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  await page.waitForSelector('[data-plan-strip]');
  const h = await page.locator('[data-plan-strip]').evaluate((el) => el.getBoundingClientRect().height);
  expect(h <= 90, `the strip stays under 90 px (${h})`);
  await page.waitForSelector('[data-header-strip] [data-replay-control="active"]', { timeout: 5000 }).catch(() => {});
  expect(await page.locator('[data-header-strip] [data-replay-control="active"]').count() === 1, 'the day is shown in the header');
  await page.keyboard.press('s');
  expect(await page.locator('[data-plan-card="b"][data-match]').count() === 1, 'Short outlines B');
  // The day chip opens the plan, read-only; keys behind it do nothing while it is open.
  await page.click('[data-header-strip] [data-replay-day]');
  await page.waitForSelector('[data-plan-view]');
  expect(await page.locator('[data-plan-view-scenario]').count() === 2 && await page.locator('[data-plan-view] input, [data-plan-view] [data-option]').count() === 0, 'A and B, nothing to tap');
  await page.keyboard.press('2');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-plan-view]', { state: 'detached' });
  expect(await page.locator('[data-row="row_sweep"]').getAttribute('data-score') === '', 'no row was scored behind it');
  expect(await page.locator('[data-facts] button[aria-pressed="true"][data-option="B"]').count() === 0, 'and does not pick it');
  // A scenario tapped on the plan fills the open Step 1: the scenario, its direction, target and planned R — no row.
  await page.click('[data-header-strip] [data-replay-day]');
  await page.waitForSelector('[data-plan-pick="a"]');
  await page.click('[data-plan-pick="a"]');
  await page.waitForSelector('[data-plan-view]', { state: 'detached' });
  const pressed = async (sel) => page.locator(`${sel}[aria-pressed="true"]`).count();
  expect(await pressed('[data-facts] [data-option="A"]') === 1, 'A picked');
  expect(await pressed('[data-facts] [data-option="Long"]') === 1, 'its direction, Long');
  expect(await pressed('[data-target-type] [data-option="PDH/PDL"]') === 1, 'its first target');
  expect(await pressed('[data-facts] [data-option="2"]') === 1, 'planned R from 2+: 2');
  expect(await page.locator('[data-row="row_sweep"]').getAttribute('data-score') === '', 'the rows stay yours to score');
  // From outside New trade: the address carries it.
  await page.goto(`${BASE}/new?plan=b`);
  await page.waitForSelector('[data-decide-step]');
  await page.waitForFunction(() => document.querySelector('[data-facts] [data-option="B"][aria-pressed="true"]'), null, { timeout: 8000 });
  expect(await pressed('[data-facts] [data-option="Short"]') === 1, 'B: Short, the other way');
  expect(!/plan=/.test(page.url()), 'the address keeps no ?plan');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Replay plan: Next replay day closes the day with one question, and the builder locks the next one from taps', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  await page.click('[data-next-replay-day]');
  await page.waitForSelector('[data-close-day]');
  await page.click('[data-day-outcomes] [data-option="A"]');
  await page.waitForSelector('[data-took-for="A"]');
  await page.click('[data-took-for="A"] [data-option="passed"]');
  await page.click('[data-next-day]');
  await page.waitForSelector('[data-replay-builder="plan"]');
  expect(await page.inputValue('[data-replay-date]') === await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }), 'the replay date starts on today, the calendar date');
  await page.click('[data-copy-last]');
  // Copy keeps the scenarios only, never the day's read (4H, 1H, taken, news, open, draw): each is asked again.
  const foot0 = await page.locator('[data-builder-footer]').innerText();
  expect(/taken before the open/.test(foot0) && /4H/.test(foot0) && /news/i.test(foot0) && /draw/i.test(foot0), `the context is asked again: ${foot0}`);
  // Copied groups are dimmed, tagged and not done until tapped once.
  const copiedN = await page.locator('[data-replay-builder="plan"] [data-copied]').count();
  expect(copiedN >= 4 && await page.locator('[data-copied-tag]').count() === copiedN, `copied groups dimmed and not done: ${copiedN}`);
  const g = (id) => page.locator(`[data-replay-builder="plan"] [data-replay-group="${id}"]`);
  await g('h4').locator('[data-option="Bull"]').click(); await g('h1').locator('[data-option="Yes"]').click();
  // Backtest plans: no news detector — no blackout, no auto red folder.
  await g('news').locator('[data-option="Data at 8:30 ET"]').click();
  expect(await page.locator('[data-replay-builder="plan"] [data-blackout]').count() === 0 && await page.locator('[data-replay-builder="plan"] [data-auto-tag]').count() === 0, 'no blackout or auto tick on a replay plan');
  await g('open').locator('[data-option="Discount"]').click();
  await g('draw-side').locator('[data-option="Above"]').click();
  await g('draw-level').locator('[data-option]').first().click();
  const aDir = await page.locator('[data-replay-scenario="a"]').getAttribute('data-replay-scenario');
  const side = (await page.locator('[data-day-bias]').getAttribute('data-day-bias')) === 'Short' ? 'high' : 'low';
  const lvl = `Asia ${side}`;
  expect(await page.locator(`[data-replay-scenario="a"] [data-replay-group="a-zones"] [data-option="${lvl}"]`).count() === 1, `${lvl} offered first (${aDir})`);
  await page.click(`[data-replay-group="taken"] [data-option="${lvl}"]`);
  expect(await page.locator(`[data-replay-scenario="a"] [data-replay-group="a-zones"] [data-option="${lvl}"]`).count() === 0, `${lvl} taken: no longer a zone`);
  expect(await page.locator('[data-overnight]').getAttribute('data-overnight') === (side === 'high' ? 'Highs run' : 'Lows run'), 'overnight follows');
  expect(await page.locator('[data-replay-scenario="a"] [data-replay-group="a-zones"] [data-option^="Major swing"]').getAttribute('title') !== null, 'the major swing tooltip');
  await page.locator('[data-replay-scenario="a"] [data-replay-group="a-zones"] [data-option^="PW"]').click();
  expect(await page.locator('[data-replay-group="a-rr"]').count() === 0, 'no rough R asked');
  expect(await page.locator('[data-replay-scenario="a"] [data-replay-group="a-zones"] [data-option^="HTF FVG"]').count() === 0, 'no HTF FVG trigger zones');
  expect(await page.locator('[data-replay-builder="plan"] input:not([data-replay-date])').count() === 0 && !/Rough R/i.test(await page.locator('[data-replay-builder="plan"]').innerText()), 'no R field, no Rough R');
  // Tap each copied group once (a copied first target may have been taken: pick it again).
  for (let i = 0; i < 12 && await page.locator('[data-replay-builder="plan"] [data-copied]').count(); i++) {
    await page.locator('[data-replay-builder="plan"] [data-copied]').first().click({ position: { x: 6, y: 6 } });
  }
  for (const k of ['a', 'b']) if (await g(`${k}-target`).locator('[aria-checked="true"], [aria-pressed="true"]').count() === 0) await g(`${k}-target`).locator('[data-option]').first().click();
  const foot1 = await page.locator('[data-builder-footer]').innerText();
  expect(/Ready to lock/.test(foot1), `every question answered: ${foot1}`);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-replay-builder]', { state: 'detached' });
  await page.waitForSelector('[data-replay-day="2"]');
  const st = await page.evaluate(async () => (await fetch('/api/replay')).json());
  expect(st.active.sequence === 2 && st.active.replay_date === await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }) && st.active.locked_at, JSON.stringify({ s: st.active?.sequence, d: st.active?.replay_date }));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Step 1: the plan section and the chart box keep one size — a tall screenshot moves nothing; Start fresh clears and restarts', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  await page.waitForSelector('[data-plan-strip="plan"]');
  const box = () => page.locator('[data-shot-slots] > div').first().evaluate((el) => `${el.offsetHeight} px (with the thumbnails ${el.parentElement.offsetHeight})`); // layout size: the paste flash scales, it never resizes
  const take = () => page.locator('[data-decide-button="take"]').evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await page.waitForTimeout(1500); // the header and plan settle first
  const [h0, t0] = [await box(), await take()];
  // A very tall chart, pasted.
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 2400;
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'tall.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  });
  await page.waitForSelector('[data-shot-slots] img');
  await page.waitForTimeout(1500); // the paste flash settles
  expect(await box() === h0 && await take() === t0, `the box stays ${h0} and Take stays put (${await box()}, ${t0} → ${await take()})`);
  // Start fresh: answers gone, the clock from zero.
  for (const k of ['2', '2']) await page.keyboard.press(k);
  await page.waitForTimeout(1200);
  await page.click('[data-start-fresh]');
  await page.click('[data-close-action="fresh"]');
  await page.waitForTimeout(300);
  expect(await page.locator('[data-shot-slots] img').count() === 0, 'the chart is cleared');
  expect(await page.locator('[data-rubric] [aria-pressed="true"], [data-rubric] [aria-checked="true"]').count() === 0, 'the rows are cleared');
  const secs = Number((await page.locator('[data-seconds]').innerText()).replace(/\D/g, '')) || 0;
  expect(secs <= 1 || secs >= 89, `the clock restarted (${secs})`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Step 1 can be edited once: Back, Edit Step 1 · once, change a row — the grade follows, the original is kept, no second edit', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  for (const k of ['2', '2', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step]');
  await page.click('[data-back]');
  await page.waitForSelector('[data-locked-step1="locked"]');
  const before = await page.locator('[data-locked-grade]').getAttribute('data-locked-grade');
  await page.click('[data-edit-step1]');
  await page.click('[data-close-action="edit"]');
  await page.waitForSelector('[data-locked-step1="editing"]');
  await page.click('[data-locked-step1] [data-row="row_sweep"] [data-pick="0"]');
  const preview = await page.locator('[data-locked-grade]').getAttribute('data-locked-grade');
  expect(preview !== before, `the grade follows the edit (${before} → ${preview})`);
  await page.click('[data-save-step1]');
  await page.waitForSelector('[data-locked-step1="edited"]');
  expect((await page.locator('[data-step1-original]').innerText()).includes(`was ${before}`), 'the original grade is shown');
  expect(await page.locator('[data-edit-step1]').count() === 0, 'no second edit');
  const t = await savedTrade(page);
  expect(t.row_sweep === 0 && t.step1_edited_at && t.step1_original.letter === before && t.decision === 'take', JSON.stringify({ r: t.row_sweep, o: t.step1_original }));
  const again = await page.evaluate(async (id) => (await fetch(`/api/trades/${id}/step1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ row_sweep: 2 }) })).status, t.id);
  expect(again === 400, 'the API refuses a second edit');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Trade summary: a Rubric v2 trade reads as v2 (rows, gate, how it is measured, still to fill); an older one says legacy', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  for (const k of ['2', '1', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step]');
  await page.click('[data-finish-later]');
  const t = await savedTrade(page);
  const openPanel = async (id) => {
    await page.evaluate((id) => sessionStorage.setItem('signature:open-trade', id), id);
    await page.goto(`${BASE}/`);
    await page.waitForSelector('[data-panel-close]', { timeout: 8000 });
  };
  await openPanel(t.id);
  await page.waitForSelector('[data-v2-summary]');
  expect(await page.locator('[data-v2-grade]').count() === 1, 'the v2 grade block');
  expect(await page.locator('[data-v2-row]').count() === 4, 'the four rows');
  expect(await page.locator('[data-v2-row="row_inversion"]').getAttribute('data-score') === '1', 'each row as scored');
  expect(/8 is A\+/.test(await page.locator('[data-v2-measure]').innerText()), 'how it is measured');
  expect(/Step 2/.test(await page.locator('[data-v2-owed]').innerText()), 'what is still to fill');
  expect(await page.locator('text=Phase 3 never fired').count() === 0 && await page.locator('[data-legacy-banner]').count() === 0, 'no checklist on a v2 trade');
  expect(await page.locator('[data-open-step2]').count() === 1, 'Open Step 2 instead of Settle');
  const old = await page.evaluate(async () => (await (await fetch('/api/trades')).json()).find((x) => x.rubric_version !== 5 && !x.deleted_at));
  await openPanel(old.id);
  await page.waitForSelector('[data-legacy-banner]');
  expect(await page.locator('[data-v2-summary]').count() === 0, 'the checklist view, as it was');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Today panel: no plan, grade, checklist or focus; notifications stay there until done, snooze to tomorrow; recent trades show the trade’s own date', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { sidebar: 'dashboard' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-today="open"]');
  expect(await page.locator('[data-today-plan], [data-today-grade], [data-today-checklist]').count() === 0, 'the removed sections are gone');
  await page.waitForSelector('[data-today-notifications]');
  // One notification, raised now (the Settings test one): it lands in the panel and stays.
  await page.evaluate(() => fetch('/api/reminders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ test: true }) }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const item = page.locator('[data-today-notification^="test:"]').first();
  await item.waitFor({ timeout: 5000 });
  await item.locator('button[aria-expanded]').click();
  await item.locator('[data-notification-action="snooze-day"]').click();
  await page.waitForSelector('[data-today-notification^="test:"]', { state: 'detached', timeout: 5000 });
  expect(/snoozed/.test(await page.locator('[data-notifications-snoozed]').innerText()), 'snoozed to tomorrow, said so');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Study: the daily question replaces the flashcards — answered once, then the answer and why', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 });
  await page.goto(`${BASE}/study?tab=question`);
  await page.waitForSelector('[data-daily-question="open"]');
  expect(await page.locator('[data-study-tab="cards"]').count() === 0 && await page.locator('[data-study-tab="question"]').count() === 1, 'Question, not Flashcards');
  await page.click('[data-option-index="2"]');
  await page.click('[data-question-submit]');
  await page.waitForSelector('[data-question-why]');
  expect(['right', 'wrong'].includes(await page.locator('[data-daily-question]').getAttribute('data-daily-question')), 'answered');
  expect(await page.locator('[data-option-index]:not([disabled])').count() === 0, 'no second answer');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Dates: a trade’s date is changed from its summary; Fix replay dates moves whole days, filling down one trading day at a time', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  for (const k of ['2', '2', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step]');
  await page.click('[data-finish-later]');
  const t = await savedTrade(page);
  await page.evaluate((id) => sessionStorage.setItem('signature:open-trade', id), t.id);
  await page.goto(`${BASE}/`);
  await page.waitForSelector('[data-v2-when]');
  await page.click('[data-change-date]');
  await page.fill('[data-v2-when-edit] input', '2023-09-14T09:45');
  await page.click('[data-save-date]');
  await page.waitForSelector('[data-v2-when]');
  const after = await page.evaluate(async (id) => (await (await fetch(`/api/trades/${id}`)).json()).date, t.id);
  expect(after.startsWith('2023-09-14T09:45'), `moved (${after})`);
  // The replay days: set the first, fill down, move them all.
  await page.goto(`${BASE}/calendar?account=${encodeURIComponent('Backtest (FX Replay)')}`);
  await page.click('[data-fix-replay-dates]');
  await page.waitForSelector('[data-replay-date-row="1"]');
  const rows = await page.locator('[data-replay-date-row]').count();
  await page.locator('[data-replay-date-row]').first().locator('input').fill('2023-09-11');
  if (rows > 1) await page.locator('[data-replay-date-row]').first().locator('[data-fill-down]').click();
  else expect(await page.locator('[data-fill-down]').isDisabled(), 'one day: nothing to fill down');
  await page.click('[data-save-replay-dates]');
  await page.waitForSelector('[data-replay-dates]', { state: 'detached' });
  const days = await page.evaluate(async () => (await (await fetch('/api/replay?all=1')).json()).days.map((d) => d.replay_date));
  expect(days[0] === '2023-09-11' && (rows < 2 || days[1] === '2023-09-12'), JSON.stringify(days));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Replay plan: with no day locked, New trade offers to plan it or trade without — unplanned, capped at B', async () => {
  const { page, errors } = await open({ width: 1920, height: 1080 }, { nav: 'side', decisionSeconds: 90 });
  const st = await page.evaluate(async () => (await fetch('/api/replay')).json());
  await page.evaluate(async (id) => fetch('/api/replay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'close', id, outcome: 'C', ends_sitting: true }) }), st.active.id);
  await page.evaluate(() => localStorage.setItem('signature.lastAccount', 'Backtest (FX Replay)'));
  await page.locator('[data-new-trade]:visible').click();
  await page.waitForSelector('[data-replay-gate]');
  const t0 = await page.locator('[data-seconds]').innerText();
  await page.waitForTimeout(1500);
  expect(await page.locator('[data-seconds]').innerText() === t0, 'the clock waits');
  await page.click('[data-gate-noplan]');
  await page.waitForSelector('[data-plan-strip="none"] [data-no-plan]');
  for (const k of ['2', '2', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  expect(await page.locator('[data-grade]').getAttribute('data-grade') === 'B', 'unplanned: max B');
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step]');
  const t = await savedTrade(page);
  expect(t.plan_scenario === 'none' && t.grade_letter === 'B' && t.replay_day_id === null, JSON.stringify({ s: t.plan_scenario, g: t.grade_letter }));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
  await lockDay();
});

await check('Trades: unfinished trades wait on their own shelf; deleting one asks only for DELETE', async () => {
  const { page, errors } = await openNewTrade();
  for (const k of ['2', '2', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('p');
  await page.waitForSelector('[data-outcome-step]');
  await page.click('[data-finish-later]');
  await page.goto(`${BASE}/`);
  await page.waitForSelector('[data-library-unfinished]');
  const t = await savedTrade(page);
  expect(await page.locator(`[data-unfinished-row="${t.id}"]`).count() === 1, 'on the shelf');
  expect(await page.locator(`[data-library-row="${t.id}"]`).count() === 0, 'not in the journal list');
  await page.locator(`[data-unfinished-row="${t.id}"] [data-unfinished-delete]`).click();
  await page.waitForSelector('[data-delete-dialog="type"]');
  await page.locator('[data-delete-dialog="type"] input').fill('DELETE');
  await page.locator('[data-delete-dialog="type"] input').press('Enter');
  await page.waitForFunction((id) => !document.querySelector(`[data-unfinished-row="${id}"]`), t.id, { timeout: 5000 });
  const gone = await page.evaluate(async (id) => (await fetch(`/api/trades/${id}`)).json().catch(() => null), t.id);
  expect(!gone || gone.deleted_at, 'in the Trash');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Step 2: closing a new trade without saving discards it (to the Trash); the right tag row glows for the result; no +1R first', async () => {
  const { page, errors } = await openNewTrade();
  for (const k of ['2', '2', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step]');
  const t = await savedTrade(page);
  expect(await page.getByText('+1R first').count() === 0, 'no +1R first');
  for (const [ended, row] of [['Win', 'worked'], ['Loss', 'me'], ['Breakeven', 'market']]) {
    await page.locator('[data-outcome-step] button', { hasText: new RegExp(`^${ended}$`) }).first().click();
    await page.waitForTimeout(200);
    const on = await page.locator('[data-tags]').getAttribute('data-tag-need-for');
    expect(on === row, `${ended}: the ${row} row glows (got ${on})`);
  }
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-close-dialog] [data-action="discard"], button[data-action="discard"], [data-discard]', { timeout: 5000 }).catch(() => {});
  await page.getByRole('button', { name: 'Discard the trade' }).click();
  await page.waitForSelector('[data-outcome-step]', { state: 'detached', timeout: 8000 });
  const gone = await page.evaluate(async (id) => (await fetch(`/api/trades/${id}`)).json().catch(() => null), t.id);
  expect(!gone || gone.deleted_at, `discarded to the Trash: ${JSON.stringify(gone)?.slice(0, 80)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('One filter: the Dashboard, Stats and the Calendar show the same rows, and a filter set on one is on the next', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side', dashAccounts: [], dashFilters: { period: 'all', sessions: [], dirs: [], pregraded: false } });
  const rows = async () => page.locator('[data-filter-panel] [data-filter-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-filter-row')));
  const seen = {};
  for (const url of ['/dashboard', '/analytics', '/calendar']) {
    await page.goto(`${BASE}${url}`); await page.waitForSelector('[data-filter-chip]');
    await page.locator('[data-filter-chip]:visible').first().click(); await page.waitForSelector('[data-filter-panel]');
    seen[url] = (await rows()).join(',');
    // Saved preferences are written a moment after a change; a full page load (goto) reads them from storage.
    if (url === '/dashboard') await page.locator('[data-filter-row="Session"] button', { hasText: /^London$/ }).click();
    await page.waitForTimeout(1200);
    seen[`${url} prefs`] = `${page.url()} ${await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('signature:preferences') || '{}').dashFilters?.sessions))}`;
  }
  expect(seen['/dashboard'] === 'Accounts,Period,Session,Direction,Grading' && seen['/analytics'] === seen['/dashboard'] && seen['/calendar'] === seen['/dashboard'], JSON.stringify(seen));
  await page.waitForURL(/session=London/, { timeout: 5000 }).catch(() => {});
  expect(/session=London/.test(page.url()), `the Calendar carries the Dashboard's filter: ${page.url()} ${JSON.stringify(seen)} ${await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('signature:preferences') || '{}').dashFilters))}`);
  expect(await page.locator('[data-filter-off="period"]').count() === 1, 'Period is greyed on the Calendar, with the reason');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Calendar: several accounts are added up (a Demo trade shows beside the backtests), each listed with its month', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side', dashAccounts: [], dashFilters: { period: 'all', sessions: [], dirs: [], pregraded: false } });
  await page.goto(`${BASE}/calendar`); await page.waitForSelector('[data-filter-chip]');
  await page.locator('[data-filter-chip]:visible').first().click(); await page.waitForSelector('[data-filter-panel]');
  const pills = page.locator('[data-filter-row="Accounts"] button').filter({ hasNotText: /^(All|Real only|Missed)$/ });
  expect(await pills.count() >= 2, `two accounts to pick: ${await pills.count()}`);
  await pills.nth(0).click(); await pills.nth(1).click();
  await page.waitForURL(/accts=/, { timeout: 6000 }).catch(() => {});
  expect(/accts=/.test(page.url()), `both accounts carried: ${page.url()}`);
  await page.waitForSelector('[data-several-accounts]');
  expect(await page.locator('[data-several-row]').count() === 2, 'one row per account');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Stats: a chart answers the mouse — a card with the figures beside the cursor, and a click pins the point', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side' });
  await page.goto(`${BASE}/analytics`); await page.waitForSelector('[data-tile]');
  const chart = page.locator('[data-tile] [data-chart="line"], [data-tile] [data-chart="bars"], [data-tile] [data-chart="bars-h"], [data-tile] [data-chart="heat"]').first();
  expect(await chart.count() === 1, 'a chart on the board');
  const box = await chart.boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.move(box.x + box.width * 0.52, box.y + box.height * 0.5);
  expect(await page.waitForSelector('[data-chart-tip]', { timeout: 3000 }).then(() => true, () => false), 'the tooltip card appears');
  await page.mouse.click(box.x + box.width * 0.52, box.y + box.height * 0.5);
  await page.mouse.move(box.x + box.width * 0.53, box.y + box.height * 0.5);
  expect(/pinned/i.test(await page.locator('[data-chart-tip]').innerText().catch(() => '')), 'a click pins it');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Dashboard: hovering the discipline axes never resizes the card', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side' });
  await page.goto(`${BASE}/dashboard`); await page.waitForSelector('[data-dash-axis]');
  await page.waitForTimeout(1500); // the cards' arrival (a small scale-in) is over before anything is measured
  const box = page.locator('[data-dash-raise-box]');
  const hs = new Set();
  for (const el of await page.locator('[data-dash-axis] text').all()) {
    const b = await el.boundingBox(); if (!b) continue;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(300); hs.add((await box.boundingBox()).height.toFixed(2));
  }
  expect(hs.size === 1, `one height: ${[...hs]}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Journal: the page uses the width — writing beside a Write about panel; templates grouped; a prompt adds a heading', async () => {
  const { page, errors } = await open({ width: 1937, height: 1117 }, { nav: 'side' });
  await page.goto(`${BASE}/journal`);
  await page.locator('text=New page').first().click();
  await page.waitForSelector('[data-template-groups]');
  expect(await page.locator('[data-template]').count() >= 15, `many templates: ${await page.locator('[data-template]').count()}`);
  await page.click('[data-template="session"]');
  await page.waitForSelector('[data-page-side]');
  const [art, side, ed] = await Promise.all(['article', '[data-page-side]', '.signature-page'].map((q) => page.locator(q).first().boundingBox()));
  expect(art.x + art.width - (side.x + side.width) < 60 && ed.width > art.width * 0.55, `no empty right side: article ${Math.round(art.width)}, editor ${Math.round(ed.width)}, side ends ${Math.round(art.x + art.width - side.x - side.width)} from the edge`);
  await page.locator('[data-page-prompt]').first().click();
  expect(await page.locator('.signature-page h3').count() === 4, 'a prompt added a heading');
  expect(await page.locator('[data-journal-toolbar] [aria-label="Undo (Ctrl+Z)"]').count() === 1, 'undo in the toolbar');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Step 1: a No trade grade asks "take anyway?" in the Take/Pass row — same height, the buttons side by side, Back returns', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  for (const k of ['2', '2', '2', '0', 'l', 'a', 'g']) await page.keyboard.press(k);
  await page.locator('[data-facts] button', { hasText: /^2R$/ }).click();
  await pickTarget(page);
  const row = await page.locator('[data-decide-button="take"]').boundingBox();
  await page.click('[data-decide-button="take"]');
  await page.waitForSelector('[data-override]');
  const [box, take, back, msg] = await Promise.all(['[data-override]', '[data-override-take]', '[data-override-back]', '[data-override] p'].map((q) => page.locator(q).boundingBox()));
  const inside = (b) => b.x >= box.x - 1 && b.x + b.width <= box.x + box.width + 1 && b.y >= box.y - 1 && b.y + b.height <= box.y + box.height + 1;
  expect(inside(take) && inside(back) && inside(msg), 'everything inside the row');
  expect(Math.abs(take.y - back.y) < 2 && Math.abs(take.height - back.height) < 2 && take.x + take.width <= back.x, 'the two buttons side by side, one height');
  expect(msg.x + msg.width <= take.x + 1, 'the question beside them, not under or over');
  expect(Math.abs(box.height - row.height) < 10, `about the height of Take/Pass: ${Math.round(box.height)} vs ${Math.round(row.height)}`);
  await page.click('[data-override-back]');
  expect(await page.waitForSelector('[data-decide-button="take"]', { timeout: 3000 }).then(() => true, () => false), 'Back returns to Take / Pass');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Missed at any time: on an untimed account, M (or the link) logs a missed trade once it has a side; the banner shows it waiting on Step 2', async () => {
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  await page.click('[data-log-missed]');
  expect(/side/.test(await page.locator('[role="alert"]').first().innerText().catch(() => '')), 'asks for the side first');
  await page.keyboard.press('s'); await page.keyboard.press('m');
  await page.waitForSelector('[data-outcome-step][data-decision="missed"]', { timeout: 5000 });
  expect(await page.locator('[data-hypothetical]').count() === 1, 'Step 2 asks what it would have done');
  const sum = await page.evaluate(async () => (await (await fetch('/api/path?summary=1')).json()));
  expect(sum.v2 && sum.v2.pending >= 1, `waiting on Step 2: ${JSON.stringify(sum.v2)}`);
  expect(!/Rubric v2/.test(await page.locator('body').innerText()), 'no "Rubric v2" left on screen');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Settings: "cockpit" finds its own category; the Cockpit button can be hidden', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side' });
  await page.locator('[aria-label="Settings"]').first().click();
  await page.fill('[data-settings-search]', 'cockpit');
  expect(await page.locator('[data-settings-cat="cockpit"]').count() === 1, 'found by name');
  await page.click('[data-settings-cat="cockpit"]');
  await page.waitForSelector('[data-cockpit-settings]');
  expect(await page.locator('[data-cockpit-open]').count() >= 1, 'the button shows by default');
  await page.locator('[data-cockpit-settings] button').nth(1).click();
  await page.waitForTimeout(300);
  expect(await page.locator('[data-cockpit-open]').count() === 0, 'hidden once switched off');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Settings → Analytics: the breakeven band can reach up to +0.50R, kept by the app and set on every page before it draws', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side' });
  const read = async () => {
    await page.goto(`${BASE}/dashboard`); await page.waitForTimeout(1500);
    return page.evaluate(async () => {
      return { band: globalThis.__signatureBeUpTo, api: (await (await fetch('/api/settings/breakeven')).json()).upTo };
    });
  };
  const before = await read();
  expect(before.band === 0.1 && before.api === 0.1, `as shipped, +0.10R: ${JSON.stringify(before)}`);
  await page.locator('[aria-label="Settings"]').first().click();
  await page.fill('[data-settings-search]', 'breakeven');
  await page.click('[data-settings-cat="analytics"]');
  await page.waitForSelector('[data-breakeven-band]');
  await page.locator('[data-breakeven-band] button', { hasText: '+0.50R' }).click();
  await page.waitForSelector('[data-breakeven-band="0.50"]');
  await page.waitForTimeout(600);
  const after = await read();
  expect(after.band === 0.5 && after.api === 0.5, `kept, and on the page from its first script: ${JSON.stringify(after)}`);
  await page.evaluate(() => fetch('/api/settings/breakeven', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ upTo: 0.1 }) }));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Side menu: Theme and Settings sit at its foot as labelled rows, the shape of the tabs', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side', railLabels: true });
  await page.waitForSelector('[data-bottom-controls="rail"]');
  const [tab, theme, settings] = await Promise.all(['[data-rail-tab="/dashboard"]', '[data-rail-bottom="theme"]', '[data-rail-bottom="settings"]'].map((q) => page.locator(q).boundingBox()));
  expect(Math.abs(theme.height - tab.height) < 2 && Math.abs(theme.x - tab.x) < 2 && Math.abs(settings.width - tab.width) < 2, `same shape: tab ${JSON.stringify(tab)} theme ${JSON.stringify(theme)} settings ${JSON.stringify(settings)}`);
  expect(/Theme/.test(await page.locator('[data-rail-bottom="theme"]').innerText()) && /Settings/.test(await page.locator('[data-rail-bottom="settings"]').innerText()), 'labelled');
  expect(settings.y > theme.y && settings.y + settings.height > 900, 'at the foot, settings under theme');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Calendar: the year under the month — twelve months, a tap opens one, the page fills the window without scrolling', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side' });
  await page.goto(`${BASE}/calendar?account=${encodeURIComponent('Backtest (FX Replay)')}&month=2026-03`);
  await page.waitForSelector('[data-year-strip="2026"]');
  expect(await page.locator('[data-year-month]').count() === 12, 'twelve months');
  expect(await page.getAttribute('[data-year-month="2026-03"]', 'aria-current') === 'date', 'the month shown is marked');
  await page.click('[data-year-month="2026-02"]');
  await page.waitForSelector('[data-year-month="2026-02"][aria-current="date"]');
  expect(/account=/.test(page.url()) && /month=2026-02/.test(page.url()), `the filter is kept: ${page.url()}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The page fits its window: the Calendar, the Journal and an open trade need no scrolling on a full screen', async () => {
  const { page, errors } = await open({ width: 1920, height: 1040 }, { nav: 'top' });
  const over = (sel) => page.evaluate((q) => { const e = document.querySelector(q); return e ? e.scrollHeight - e.clientHeight : null; }, sel);
  await page.goto(`${BASE}/calendar?month=2026-02`);
  await page.waitForSelector('[data-year-strip]'); await page.waitForTimeout(700);
  expect(await over('.signature-enter') <= 1, `the calendar: ${await over('.signature-enter')}px over`);
  const foot = await page.evaluate(() => innerHeight - document.querySelector('[data-year-strip]').getBoundingClientRect().bottom);
  expect(foot >= 0 && foot < 40, `no empty space under it: ${foot}px`);
  await page.goto(`${BASE}/journal`);
  await page.waitForSelector('[data-journal-strip]');
  await page.waitForSelector('[data-journal-strip] [data-lg-on]', { timeout: 8000 });
  const id = await page.evaluate(async () => (await (await fetch('/api/trades')).json()).find((t) => !t.deleted_at)?.id);
  await page.evaluate((t) => sessionStorage.setItem('signature:open-trade', t), id);
  await page.goto(`${BASE}/`);
  await page.waitForSelector('[data-panel-close]'); await page.waitForTimeout(1200);
  const cut = await page.evaluate(() => { const e = document.querySelector('[data-window-scroll]'); return e.scrollHeight - e.clientHeight; });
  expect(cut <= 1, `the trade window: ${cut}px over`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Cold Read can be left at any moment: Exit to Study is always there and puts Study back', async () => {
  const { page, errors } = await open({ width: 1500, height: 950 });
  await page.goto(`${BASE}/study?tab=cold`);
  await page.waitForSelector('[data-cold-home]');
  const day = page.locator('[data-cold-days] button, button[data-cold-day], [data-cold-start]').locator('visible=true').and(page.locator(':enabled')).first();
  if (!(await day.count())) { await page.context().close(); return; }
  await day.click();
  await page.waitForSelector('[data-cold-item]');
  await page.click('[data-cold-exit]');
  await page.waitForFunction(() => !document.querySelector('[data-cold-item]') && document.querySelector('[data-study-tab]'), null, { timeout: 5000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Study: the daily trade review — the result hidden until three answers, then two more, saved once', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side' });
  // The day's trade with words that give the ending away, and a Result screenshot (the seed has neither).
  await page.route('**/api/study/review?**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch(); const j = await res.json();
    if (j.trade) { j.trade.explanation = 'It ran straight to target.'; j.trade.lesson = 'Wait for the close.'; j.resultShot = 'e2e/result.png'; if (!j.trade.screenshot_path) j.trade.screenshot_path = 'e2e/entry.png'; }
    await route.fulfill({ response: res, json: j });
  });
  await page.goto(`${BASE}/study?tab=review`);
  await page.waitForSelector('[data-trade-review]');
  expect(await page.locator('[data-review-result]').count() === 0 && await page.locator('[data-review-hidden]').count() === 1, 'the result waits');
  const body = await page.locator('[data-trade-review]').innerText();
  expect(!/ran straight to target|Wait for the close/.test(body), 'no explanation or lesson before the result');
  expect(await page.locator('[data-review-result-shot]').count() === 0, 'no result chart before the result');
  for (const id of ['again', 'grade', 'focus']) await page.locator(`[data-review-q="${id}"] [data-review-option]`).first().click();
  await page.click('[data-review-reveal]');
  await page.waitForSelector('[data-review-result]');
  await page.waitForSelector('[data-review-result-shot]');
  expect(await page.locator('[data-review-words]').count() === 1 && await page.locator('[data-review-lesson]').count() === 1, 'the words come with the result');
  const two = await page.evaluate(() => { const f = [...document.querySelectorAll('[data-review-charts] figure')].map((e) => e.getBoundingClientRect()); return f.length === 2 && Math.abs(f[0].top - f[1].top) < 2; });
  expect(two, 'entry and result side by side');
  await page.waitForTimeout(600);
  const fits = await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && [...document.querySelectorAll('main, [data-scroll-page]')].every((e) => e.scrollHeight <= e.clientHeight + 1));
  expect(fits, 'still no scroll');
  for (const id of ['decided', 'lesson']) await page.locator(`[data-review-q="${id}"] [data-review-option]`).first().click();
  await page.fill('[data-review-note]', 'Same as the playbook says.');
  await page.click('[data-review-save]');
  await page.waitForSelector('[data-trade-review="done"]');
  const again = await page.evaluate(async () => (await fetch('/api/study/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trade_id: 'x', answers: {} }) })).status);
  expect(again === 400, 'a second review the same day is refused');
  expect(/1/.test(await page.locator('[data-review-stats]').innerText()), 'counted');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Daily welcome: once a day, the P&L counts up to its figure, the line draws, Start trading opens Home; not again the same day', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side', __welcome: true });
  await page.evaluate(() => localStorage.removeItem('signature:welcome-day'));
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-daily-welcome]', { timeout: 8000 });
  const want = await page.evaluate(async () => (await (await fetch(`/api/welcome?today=${new Date().toLocaleDateString('en-CA')}`)).json()));
  const first = await page.locator('[data-welcome-total]').innerText();
  await page.waitForTimeout(5200);
  const last = await page.locator('[data-welcome-total]').innerText();
  const num = (t) => Number(t.replace(/[^0-9.]/g, '')) * (/−/.test(t) ? -1 : 1);
  const target = want.total ?? want.totalR;
  expect(Math.abs(num(last) - target) < 0.06 * Math.max(1, Math.abs(target)) && Math.abs(num(first)) < Math.abs(num(last)) + 0.0001, `counted up from ${first} to ${last} (want ${target})`);
  expect(await page.locator('[data-welcome-stats] > div').count() === 5, 'five figures');
  expect(await page.locator('[data-daily-welcome] button').count() === 1, 'one button');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('signature:welcome-log') || '[]').some((e) => e.why === 'Shown')), 'the welcome logs that it showed');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('signature:welcome-log') || '[]').some((e) => e.why === 'Seen')), 'and that it was seen, after five seconds on screen');
  await page.goto(`${BASE}/journal`); await page.evaluate(() => localStorage.removeItem('signature:welcome-day')); await page.reload();
  await page.waitForSelector('[data-daily-welcome]', { timeout: 8000 });
  await page.waitForTimeout(4500);
  await page.click('[data-welcome-trade]');
  await page.waitForURL(/\/dashboard/, { timeout: 6000 });
  await page.reload(); await page.waitForTimeout(1500);
  expect(await page.locator('[data-daily-welcome]').count() === 0, 'once a day');
  // A window left open overnight: the next day's welcome comes on the next focus, without a reload.
  await page.evaluate(() => { localStorage.setItem('signature:welcome-day', '2000-01-01'); window.dispatchEvent(new Event('focus')); });
  expect(await page.waitForSelector('[data-daily-welcome]', { timeout: 6000 }).then(() => true, () => false), 'a new day, the same window: welcomed on focus');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Liquid glass: the title bar controls refract; Classic and the Frost level leave them as they were', async () => {
  const { page, errors } = await open({ width: 1600, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForFunction(() => document.querySelectorAll('[data-lg-on]').length >= 3, null, { timeout: 10000 });
  const glass = await page.evaluate(() => [...document.querySelectorAll('[data-lg-on]')].map((e) => ({
    filter: getComputedStyle(e).backdropFilter, mask: getComputedStyle(e).maskImage,
    radius: parseFloat(getComputedStyle(e).borderTopLeftRadius), shape: e.dataset.lgShape ?? null,
    bg: getComputedStyle(e).backgroundColor, id: (getComputedStyle(e).backdropFilter.match(/#(lg-\d+)/) || [])[1] })));
  // A rounded control is a vector surface: the lens is clipped by its own corner, never a bitmap (sharp at any size).
  expect(glass.every((g) => /url\(/.test(g.filter) && g.mask === 'none' && g.radius > 0 && !g.shape), `every control is glass, clipped by its own corner: ${JSON.stringify(glass.slice(0, 2))}`);
  expect(await page.evaluate((ids) => ids.every((id) => document.getElementById(id)?.querySelector('feDisplacementMap')), glass.map((g) => g.id)), 'each filter refracts (a displacement map)');
  expect(await page.evaluate((ids) => ids.every((id) => { const im = document.getElementById(id).querySelector('feImage'); return Number(im.getAttribute('width')) > 0 && !/%/.test(im.getAttribute('width')); }), glass.map((g) => g.id)), 'the map is sized in pixels, never "100%" of the hidden svg');
  expect(await page.evaluate(() => document.documentElement.dataset.glassTier) === 'full', 'unmeasured: Full');
  // Classic: back to exactly what it was.
  await page.evaluate(() => { const k = 'signature:preferences'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), glassStyle: 'classic' })); });
  await page.reload(); await page.waitForTimeout(1500);
  expect(await page.locator('[data-lg-on]').count() === 0, 'Classic: no refraction');
  // Liquid at the Frost level (a slow machine): none either, and the level is on the page for the stylesheet.
  await page.evaluate(() => { const k = 'signature:preferences'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), glassStyle: 'liquid' })); localStorage.setItem('signature:glass-tier', 'frost'); });
  await page.reload(); await page.waitForTimeout(1500);
  expect(await page.locator('[data-lg-on]').count() === 0, 'Frost: no refraction');
  expect(await page.evaluate(() => document.documentElement.dataset.glassTier) === 'frost', 'the level is on the page');
  // Lens: the same glass (the kit has one kind).
  await page.evaluate(() => localStorage.setItem('signature:glass-tier', 'lens'));
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('[data-lg-on]').length >= 3, null, { timeout: 10000 });
  expect(await page.evaluate(() => { const id = (getComputedStyle(document.querySelector('[data-lg-on]')).backdropFilter.match(/#(lg-\d+)/) || [])[1]; return document.getElementById(id).querySelectorAll('feDisplacementMap').length; }) === 3, 'Lens: it bends');
  await page.evaluate(() => localStorage.removeItem('signature:glass-tier'));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Glass Lab: four live scenes, a frame meter, Measure sets the level for this machine; opened from Settings', async () => {
  const { page, errors } = await open({ width: 1600, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.removeItem('signature:glass-tier'); localStorage.removeItem('signature:glass-measure'); });
  await page.goto(`${BASE}/dashboard`);
  await page.locator('[aria-label="Settings"]').first().click();
  await page.click('[data-settings-cat="appearance"]');
  await page.locator('[data-open-glass-lab]').scrollIntoViewIfNeeded();
  expect(/Not measured on this machine yet/.test(await page.locator('[data-glass-level]').innerText()), 'Settings says it has not been measured');
  await page.click('[data-open-glass-lab]');
  await page.waitForURL(/\/lab\/glass/, { timeout: 8000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-glass-lab] [data-lab-scene] [data-lg-on]').length === 4, null, { timeout: 15000 });
  expect(await page.locator('[data-lab-scene]').count() === 4, 'four scenes');
  await page.waitForFunction(() => /\d/.test(document.querySelector('[data-lab-fps]')?.textContent || ''), null, { timeout: 8000 });
  // Measured once the lab has landed: its entrance rises 10px, slow in a software-rendered browser.
  await page.waitForFunction(() => { const t = getComputedStyle(document.querySelector('[data-glass-lab]')).transform; return t === 'none' || /^matrix\(1, 0, 0, 1, 0, 0\)$/.test(t); }, null, { timeout: 10000 }).catch(() => {});
  // The page itself also rises in on arrival; measure once the whole column has settled.
  await page.waitForFunction(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1, null, { timeout: 4000 }).catch(() => {});
  const fits = await page.evaluate(() => {
    const d = document.documentElement;
    if (d.scrollHeight <= innerHeight + 1 && d.scrollWidth <= innerWidth + 1) return null;
    const out = [...document.querySelectorAll('body *')].map((e) => ({ e, r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.bottom > innerHeight + 1 || r.right > innerWidth + 1).slice(-3)
      .map(({ e, r }) => `${e.tagName}.${String(e.className).slice(0, 40)}[${Object.keys(e.dataset).join(',')}] ${Math.round(r.right)}×${Math.round(r.bottom)}`);
    return `${d.scrollWidth}×${d.scrollHeight} in ${innerWidth}×${innerHeight}: ${out.join(' | ')}`;
  });
  expect(!fits, `the lab fits the window (${fits})`);
  await page.click('[data-lab-measure]');
  await page.waitForFunction(() => localStorage.getItem('signature:glass-measure'), null, { timeout: 12000 });
  const m = await page.evaluate(() => JSON.parse(localStorage.getItem('signature:glass-measure')));
  expect(m.fps > 0 && m.p95 > 0, `measured ${JSON.stringify(m)}`);
  expect(/Last run: \d+ fps/.test(await page.locator('[data-lab-measured]').innerText()), 'the run is reported');
  const tier = await page.evaluate(() => document.documentElement.dataset.glassTier);
  expect(['full', 'lens', 'frost', 'solid'].includes(tier), `the app follows the measurement (${tier})`);
  await page.evaluate(() => { localStorage.removeItem('signature:glass-tier'); localStorage.removeItem('signature:glass-measure'); });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Motion Lab: five or more animations for each kind play on real glass, tune, pick, and copy out as presets', async () => {
  const { page, errors } = await open({ width: 1600, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => localStorage.removeItem('signature.motionLab.v1'));
  await page.goto(`${BASE}/lab/glass`);
  await page.click('[data-lab-tab="motion"]');
  await page.waitForSelector('[data-motion-lab]');
  expect(await page.evaluate(() => localStorage.getItem('signature.glassLab.tab')) === 'motion', 'the tab is remembered');
  for (const kind of ['window', 'popover', 'menu', 'toast']) {
    await page.click(`[data-motion-kind="${kind}"]`);
    const defs = await page.locator('[data-motion-def]').evaluateAll((els) => els.map((e) => e.getAttribute('data-motion-def')));
    expect(defs.length >= 5, `${kind}: ${defs.length} animations`);
    for (const id of defs) {
      // A new one is chosen and plays once on its own; the one already chosen is opened with Open.
      if (await page.locator(`[data-motion-def="${id}"]`).getAttribute('aria-pressed') !== 'true') await page.click(`[data-motion-def="${id}"]`);
      const still = () => page.waitForFunction(() => { const el = document.querySelector('[data-motion-panel]'); return el && !el.getAnimations({ subtree: true }).length; }, null, { timeout: 8000 });
      await page.waitForTimeout(250); await still();
      if (await page.evaluate(() => document.querySelector('[data-motion-panel]').style.visibility === 'hidden')) { await page.click('[data-motion-play]'); await page.waitForTimeout(100); await still(); }
      expect(await page.evaluate(() => { const el = document.querySelector('[data-motion-panel]'); return el.style.visibility !== 'hidden' && el.hasAttribute('data-lg-on'); }), `${id}: lands open, on glass`);
      await page.click('[data-motion-play]');
      await page.waitForFunction(() => document.querySelector('[data-motion-panel]')?.style.visibility === 'hidden', null, { timeout: 8000 });
    }
  }
  // Tune one, pick it, and the copy carries it.
  await page.click('[data-motion-kind="menu"]');
  await page.click('[data-motion-def="menu-pour"]');
  await page.locator('[data-motion-slider="stagger"] input').fill('48');
  await page.click('[data-motion-seg="close"] [data-option="fade"]');
  await page.click('[data-motion-pick]');
  expect(await page.locator('[data-motion-def="menu-pour"] [data-motion-picked]').count() === 1, 'marked as the pick');
  await page.fill('[data-motion-preset-name]', 'Slow pour');
  await page.click('[data-motion-save]');
  expect(await page.locator('[data-motion-presets] li').count() === 1, 'the preset is listed');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('signature.motionLab.v1')));
  expect(saved.picks.menu.motion === 'menu-pour' && saved.picks.menu.params.stagger === 48 && saved.picks.menu.params.close === 'fade', JSON.stringify(saved.picks));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('[data-motion-copy]');
  const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  expect(/signature-motion-presets/.test(copied) && /"Pour"/.test(copied) && /Slow pour/.test(copied), `copied: ${copied.slice(0, 120)}`);
  // Pasted back in a clean lab, it comes back.
  await page.evaluate(() => localStorage.removeItem('signature.motionLab.v1'));
  await page.reload();
  await page.waitForSelector('[data-motion-lab]');
  await page.click('[data-motion-import-open]');
  await page.fill('[data-motion-import]', copied);
  await page.click('[data-motion-import-apply]');
  expect(/Added 1 picks and 1 presets/.test(await page.locator('[data-motion-note]').innerText()), 'imported');
  // A pick is used by the real app at once; Back to the default undoes it.
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(600);
  const want = await page.evaluate(() => { const ls = JSON.parse(localStorage.getItem('signature.motionLab.v1')); const p = { ...ls.picks.menu.params, bezel: 31, close: 'mirror' }; ls.picks.window = { motion: 'window-rise', params: p }; localStorage.setItem('signature.motionLab.v1', JSON.stringify(ls)); return `${p.bezel},${p.refraction},${p.frost}`; });
  await page.locator('[data-new-trade]:visible').first().click();
  await page.waitForFunction((w) => { const s = document.querySelector('[data-sheet]'); return s?.dataset.motionKind === 'window' && s.dataset.liquid === w; }, want, { timeout: 6000 }).catch(() => expect(false, 'New trade opens with the pick and its glass'));
  await page.waitForFunction(() => !document.querySelector('[data-glass-drop]'), null, { timeout: 8000 });
  await page.goto(`${BASE}/lab/glass`);
  await page.waitForSelector('[data-motion-lab]');
  await page.click('[data-motion-kind="menu"]');
  await page.click('[data-motion-unpick]');
  expect(await page.evaluate(() => !JSON.parse(localStorage.getItem('signature.motionLab.v1')).picks.menu), 'back to the default');
  expect(await page.locator('[data-motion-def="menu-drop"] [data-motion-default]').innerText().then((t) => /in the app/i.test(t)), 'the default is what the app uses again');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Path horizons: Now is the page as it was; a payout logged from Someday is split into funds and unlocks Support my parents', async () => {
  const { page, errors } = await open({ width: 1440, height: 1000 }, { nav: 'side' });
  const j = (u, body) => fetch(`${BASE}${u}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  await page.goto(`${BASE}/path`);
  await page.waitForSelector('[data-path-tabs]');
  expect(await page.locator('[data-horizon-tabs]').count() === 1, 'the horizon switch sits above the page');
  const funded = (await j('/api/prop', { preset: 1, label: 'E2E Funded', started_on: '2026-01-05' })).account.id;
  await page.goto(`${BASE}/path?h=someday`);
  await page.waitForSelector('[data-funds]');
  expect(/No payout yet/.test(await page.locator('[data-item="sd-parents"]').innerText()), 'no payout yet, never 0%');
  await page.click('[data-log-payout]');
  await page.waitForSelector('[data-payout-form]');
  await page.fill('input[data-payout-amount]', '1000');
  await page.click('[data-payout-save]');
  await page.waitForSelector('[data-payout] [data-split]');
  const split = await page.locator('[data-payout]').first().innerText();
  expect(/Buffer/.test(split) && /Fun/.test(split), `the payout shows its split: ${split}`);
  expect(await page.locator('[data-item="sd-parents"][data-state="unlocked"]').count() === 1, 'Support my parents unlocked');
  expect(Number(await page.locator('[data-fund="buffer"] [data-bar]').getAttribute('data-bar')) > 0, 'the Buffer bar moved');
  for (const h of ['next', 'trophies']) {
    await page.goto(`${BASE}/path?h=${h}`);
    await page.waitForSelector(`[data-horizons="${h}"]`);
  }
  expect(await page.locator('[data-trophy="item"]').count() >= 1, 'the unlock is a trophy');
  await fetch(`${BASE}/api/prop/${funded}`, { method: 'DELETE' });
  expect(!errors.length, errors.join(' | '));
});

await check('Paths: a goal outside the app from a template — a number counted up, a checklist ticked, a step marked done by hand, a free path, the trading path untouched', async () => {
  const { page, errors } = await open({ width: 1440, height: 1000 }, { nav: 'side' });
  const before = await (await fetch(`${BASE}/api/path?summary=1`)).json();
  await page.goto(`${BASE}/path`);
  await page.waitForSelector('[data-path-tabs]');
  await page.click('[data-path-new]');
  await page.waitForSelector('[data-path-new-sheet]');
  expect(await page.locator('[data-path-template]').count() >= 6, 'five templates and a copy');
  await page.click('[data-path-template="life_goal"]');
  await page.fill('[data-path-new-name]', 'E2E full-time');
  await page.fill('[data-path-new-date]', '2030-06-30');
  await page.click('[data-path-new-create]');
  // A new path opens in the editor: rename a step, give it a date, and save.
  await page.waitForSelector('[data-path-editor]', { timeout: 15000 });
  expect(await page.locator('[data-path-number-editor]').count() >= 1 && await page.locator('[data-path-checklist-editor]').count() === 1, 'number and checklist editors');
  await page.locator('[data-path-step-due]').first().fill('2029-01-31');
  await page.click('[data-path-save]');
  await page.waitForSelector('[data-path-tabs]');
  await page.waitForFunction(() => !location.search.includes('edit=1'));
  expect(/E2E full-time/.test(await page.locator('[aria-current="page"][data-path-tab]').innerText()), 'its tab is the current one');
  expect(await page.locator('[data-path-target]').count() === 1, 'the countdown to its date');
  expect(await page.locator('[data-path-due]').count() >= 1, 'the step shows its date');
  // The runway, counted up by its step ($500), then set outright to the target: the step finishes, the next starts.
  const runway = page.locator('[data-path-number]').first();
  await runway.locator('[data-path-plus]').click();
  await page.waitForFunction(() => /\$500 \/ \$18,000/.test(document.querySelector('[data-path-number] [data-path-value]')?.textContent ?? ''));
  await runway.locator('[data-path-set]').click();
  await runway.locator('[data-path-set-value]').fill('18000');
  await runway.locator('[data-path-set-save]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-path-step="done"]').length === 1, null, { timeout: 10000 });
  // A checklist ticks on its own; the active step (green months) is marked done by hand, with a note.
  await page.locator('[data-path-checklist] [data-path-item]').first().click();
  await page.waitForFunction(() => /1 \/ 4/.test(document.querySelector('[data-path-checklist]')?.textContent ?? ''));
  await page.locator('[data-path-step="active"] [data-path-mark-done]').click();
  await page.locator('[data-path-step="active"] [data-path-done-note]').fill('Three green months on the real account, counted on paper.');
  await page.locator('[data-path-step="active"] [data-path-done-save]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-path-step="done"]').length === 2, null, { timeout: 10000 });
  expect(/counted on paper/.test(await page.locator('[data-path-step="done"]').nth(1).innerText()), 'the note stays with the step');
  // Any order: every step open at once.
  await page.click('[data-path-edit]');
  await page.waitForSelector('[data-path-meta]');
  await page.locator('[data-path-meta] button', { hasText: 'Any order' }).click();
  await page.click('[data-path-save]');
  await page.waitForSelector('[data-path-tabs]');
  await page.waitForFunction(() => document.querySelectorAll('[data-path-step="locked"]').length === 0 && document.querySelectorAll('[data-path-step="active"]').length === 2);
  // The trading path is as it was, and still the one the banner follows.
  const after = await (await fetch(`${BASE}/api/path?summary=1`)).json();
  expect(after.banner === before.banner && !after.name, `banner: ${after.banner}`);
  // Gone again: the path and its steps.
  page.once('dialog', (d) => d.accept());
  await page.click('[data-path-delete]');
  await page.locator('button', { hasText: 'Delete path' }).click();
  await page.waitForFunction(() => !/E2E full-time/.test(document.querySelector('[data-path-tabs]')?.textContent ?? ''), null, { timeout: 10000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Living wallpaper: drawn behind the screens and moving, set in Settings, still under Reduce motion, behind Trades too', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => localStorage.removeItem('signature:wallpaper'));
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('canvas[data-wallpaper="ribbon"]', { timeout: 8000 });
  const f0 = Number(await page.locator('canvas[data-wallpaper]').getAttribute('data-wallpaper-frame'));
  await page.waitForTimeout(700);
  const f1 = Number(await page.locator('canvas[data-wallpaper]').getAttribute('data-wallpaper-frame'));
  expect(f1 > f0, `it moves (frames ${f0} → ${f1})`);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('canvas[data-wallpaper]')).zIndex) === '-1', 'behind everything');
  // Settings → Appearance: the choice, under Liquid.
  await page.locator('[aria-label="Settings"]').first().click();
  await page.click('[data-settings-cat="appearance"]');
  await page.click('[data-wallpaper-choice="session"]');
  await page.waitForSelector('canvas[data-wallpaper="session"]', { timeout: 4000 });
  for (const w of ['waves', 'silk', 'discipline']) { await page.click(`[data-wallpaper-choice="${w}"]`); await page.waitForSelector(`canvas[data-wallpaper="${w}"][data-wallpaper-frame]`, { timeout: 4000 }); }
  await page.click('[data-wallpaper-choice="plain"]');
  await page.waitForFunction(() => !document.querySelector('canvas[data-wallpaper]'), null, { timeout: 4000 });
  await page.click('[data-wallpaper-choice="ribbon"]');
  await page.keyboard.press('Escape');
  // Trades too: its bars need something to bend.
  await page.goto(`${BASE}/`);
  await page.waitForSelector('canvas[data-wallpaper="ribbon"][data-wallpaper-frame]', { timeout: 8000 });
  // Reduce motion: one still frame.
  await page.evaluate(() => { const k = 'signature:preferences'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), reduceMotion: true })); });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('canvas[data-wallpaper]', { timeout: 8000 });
  expect(await page.locator('canvas[data-wallpaper]').getAttribute('data-wallpaper-fps') === '0', 'still under Reduce motion');
  const s0 = await page.locator('canvas[data-wallpaper]').getAttribute('data-wallpaper-frame');
  await page.waitForTimeout(600);
  expect(await page.locator('canvas[data-wallpaper]').getAttribute('data-wallpaper-frame') === s0, 'no frames drawn while still');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Every menu drops out of its button: Filters, Cards, the theme grid, Discuss with Claude', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`); await page.waitForTimeout(800);
  const drops = async (click, sel, name) => {
    await click();
    await page.waitForSelector(`${sel}[data-glass-drop="open"]`, { state: 'attached', timeout: 4000 }).then(() => {}, () => expect(false, `${name}: no drop`));
    await page.waitForFunction((q) => { const m = document.querySelector(q); return m?.dataset.lgOn && !m.dataset.glassDrop; }, sel, { timeout: 8000 }).catch(() => expect(false, `${name}: not glass at rest`));
  };
  await drops(() => page.locator('[data-filter-chip]:visible').first().click(), '[data-filter-panel]', 'Filters');
  await page.locator('[data-filter-chip]:visible').first().click();
  await page.waitForSelector('[data-filter-panel]', { state: 'detached', timeout: 4000 });
  await drops(() => page.locator('[data-dash-action="cards"]:visible').first().click(), '[data-dash-arrange]', 'Cards');
  await page.locator('[data-dash-action="cards"]:visible').first().click();
  await page.waitForSelector('[data-dash-arrange]', { state: 'detached', timeout: 4000 });
  await drops(() => page.keyboard.press('t'), '[role="dialog"][aria-label="Theme"]', 'Theme grid');
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/journal`); await page.waitForTimeout(900);
  const discuss = page.locator('button:has-text("with Claude"):visible').first();
  if (await discuss.count()) await drops(() => discuss.click(), '[role="menu"]', 'Discuss with Claude');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('New trade opens as a glass drop from its button, the window is glass, and it closes back into the button; Classic keeps the old window', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(800);
  await page.locator('[data-new-trade]:visible').first().click();
  await page.waitForSelector('[data-glass-drop="open"]', { state: 'attached', timeout: 4000 });
  // The window itself is the drop: in flight it is moved by a transform, its contents riding in it.
  const mid = await page.waitForFunction(() => { const s = document.querySelector('[data-sheet][data-glass-drop]'); const a = s?.getAnimations().find((x) => x.id === 'lg-drop'); const m = s && getComputedStyle(s).transform; return s && a && getComputedStyle(s).visibility === 'visible' && m && m !== 'none' ? { m, rim: getComputedStyle(s, '::before').backdropFilter, clear: s.hasAttribute('data-fly-clear') } : null; }, null, { timeout: 4000, polling: 'raf' });
  const flown = await mid.jsonValue();
  expect(/matrix/.test(flown.m), 'the window flies by transform, with the one drop every window and menu uses');
  // In flight it is frosted glass (or, bigger than the screen, milky glass without frost); it bends once it lands.
  expect(flown.clear ? flown.rim === 'none' : /blur\(/.test(flown.rim), `glass in flight, no per-frame bend: ${flown.rim}`);
  expect(await page.locator('[data-glass-drop]').count() === 1, 'no separate drop element');
  // It rests, and every flight style is gone.
  await page.waitForFunction(() => !document.querySelector('[data-glass-drop]') && document.querySelector('[data-sheet]')?.dataset.lgOn, null, { timeout: 8000 });
  expect(await page.evaluate(() => { const s = document.querySelector('[data-sheet]'); return !s.style.transform && !s.style.borderRadius && [...s.children].every((c) => !c.style.opacity); }), 'the flight leaves nothing behind');
  const sheet = await page.evaluate(() => { const s = document.querySelector('[data-sheet]'); const b = getComputedStyle(s); return { vis: b.visibility, filter: b.backdropFilter, liquid: s.dataset.liquid }; });
  expect(sheet.vis === 'visible' && /url\(/.test(sheet.filter) && sheet.liquid, `the window is glass: ${JSON.stringify(sheet)}`);
  expect(await page.evaluate(() => { const id = (getComputedStyle(document.querySelector('[data-sheet]')).backdropFilter.match(/#(lg-\d+)/) || [])[1]; return Number(document.getElementById(id)?.querySelector('feGaussianBlur')?.getAttribute('stdDeviation')) >= 3; }), 'lightly frosted: clear enough to see the page bend, enough to read through');
  // Closing: back into the button, and on to the screen it came from.
  await page.locator('[data-sheet] button:has-text("Trade without a plan")').click({ timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(300);
  await page.locator('[data-new-trade]:visible').first().click();
  await page.waitForSelector('[data-glass-drop="close"]', { state: 'attached', timeout: 4000 });
  await page.waitForURL(/\/dashboard/, { timeout: 8000 });
  await page.waitForFunction(() => !document.querySelector('[data-glass-drop]'), null, { timeout: 6000 });
  // Again and again: a close never leaves New trade unable to open (it once needed a tab switch).
  for (let i = 0; i < 3; i++) {
    await page.locator('[data-new-trade]:visible').first().click();
    await page.waitForSelector('[data-sheet]', { timeout: 6000 });
    await page.waitForFunction(() => !document.querySelector('[data-glass-drop]'), null, { timeout: 8000 });
    await page.locator('[data-sheet] button:has-text("Trade without a plan")').click({ timeout: 1000 }).catch(() => {});
    await page.locator('[data-new-trade]:visible').first().click();
    await page.waitForURL(/\/dashboard/, { timeout: 8000 });
    await page.waitForSelector('[data-capture-root]', { state: 'detached', timeout: 6000 });
  }
  // And if a close ever did leave the address on /new with no window, New trade still opens.
  await page.evaluate(() => history.pushState(null, '', '/new'));
  await page.waitForTimeout(300);
  await page.locator('[data-new-trade]:visible').first().click();
  await page.waitForSelector('[data-sheet]', { timeout: 8000 });
  await page.goto(`${BASE}/dashboard`);
  // Classic: the old window, no drop.
  await page.evaluate(() => { const k = 'signature:preferences'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), glassStyle: 'classic' })); });
  await page.reload(); await page.waitForTimeout(800);
  await page.locator('[data-new-trade]:visible').first().click();
  await page.waitForSelector('[data-sheet]', { timeout: 6000 });
  await page.waitForTimeout(500);
  expect(await page.locator('[data-glass-drop]').count() === 0 && !(await page.locator('[data-sheet]').getAttribute('data-liquid')), 'Classic: no drop, a solid window');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Liquid glass is never cut off: on every screen, nothing holding glass has its own frost, a filter, opacity, a mask or a blend mode', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side', glassStyle: 'liquid' });
  const bad = [];
  for (const url of SCREENS) {
    await page.goto(`${BASE}${url}`);
    await page.waitForTimeout(1800); // arrivals over, maps on screen
    if (url === '/new') await windowSettled(page);
    const found = await page.evaluate(() => {
      const out = [];
      for (const g of document.querySelectorAll('[data-lg-on]')) {
        for (let a = g.parentElement; a && a !== document.documentElement; a = a.parentElement) {
          const s = getComputedStyle(a);
          const why = s.backdropFilter !== 'none' ? 'frost' : s.filter !== 'none' ? 'filter' : Number(s.opacity) < 1 ? 'opacity'
            : (s.maskImage && s.maskImage !== 'none') ? 'mask' : s.mixBlendMode !== 'normal' ? 'blend' : null;
          if (why) { out.push(`${why} on ${a.tagName.toLowerCase()}.${String(a.className).split(' ').slice(0, 2).join('.')} over ${g.tagName.toLowerCase()}[${Object.keys(g.dataset).slice(0, 2).join(',')}]`); break; }
        }
      }
      return [...new Set(out)];
    });
    for (const f of found) bad.push(`${url}: ${f}`);
  }
  expect(!bad.length, bad.slice(0, 6).join(' | '));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Dialogs and menus open as glass drops out of what opened them, and close back into it; a menu lands quickly, in its motion tint', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(1200);
  // A dialog (Share).
  await page.locator('button:has-text("Share")').first().click();
  await page.waitForSelector('[data-glass-drop="open"]', { state: 'attached', timeout: 4000 });
  await page.waitForFunction(() => { const d = document.querySelector('[role="dialog"][aria-modal="true"]'); return d?.dataset.lgOn && !document.querySelector('[data-glass-drop]') && getComputedStyle(d).visibility === 'visible'; }, null, { timeout: 8000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-glass-drop="close"]', { state: 'attached', timeout: 4000 });
  await page.waitForFunction(() => !document.querySelector('[role="dialog"][aria-modal="true"]') && !document.querySelector('[data-glass-drop]'), null, { timeout: 6000 });
  // A menu (a Select in Settings → Notifications).
  await page.locator('[aria-label="Settings"]').first().click();
  await page.click('[data-settings-cat="notifications"]');
  const field = page.locator('[role="combobox"]:visible').first();
  await field.scrollIntoViewIfNeeded();
  const t0 = Date.now();
  await field.click();
  const list = `#${await field.getAttribute('aria-controls')}`;
  await page.waitForFunction((sel) => { const m = document.querySelector(sel); return m?.dataset.lgOn && getComputedStyle(m).visibility === 'visible' && !document.querySelector('[data-glass-drop]'); }, list, { timeout: 8000 });
  const ms = Date.now() - t0;
  const tints = await page.evaluate((sel) => [getComputedStyle(document.querySelector(sel)).getPropertyValue('--lg-tint'), getComputedStyle(document.documentElement).getPropertyValue('--lg-window-tint')], list);
  // The tint is the motion's (the built-in set's 30%, chosen in the Motion Lab), on the menu itself.
  expect(/30%/.test(tints[0]) && /62%/.test(tints[1]), `a menu wears its motion's tint: ${tints.join(' / ')}`);
  expect(ms < 6000, `the menu landed (${ms} ms in this slow browser)`);
  await page.keyboard.press('Escape');
  await page.waitForFunction((sel) => !document.querySelector(sel), list, { timeout: 4000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Tabs glide like the Study pill (no stretch, landing on the compositor), and every control is glass with Liquid', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(1000);
  // The title bar pill: a spring-sampled transform move from the last tab, never stretched wider than the two tabs are.
  await page.locator('header.titlebar-drag a[href="/calendar"]').first().click();
  const move = await page.waitForFunction(() => {
    const pill = document.querySelector('header.titlebar-drag a [data-liquid]');
    const a = pill?.getAnimations()[0];
    if (!a) return null;
    const kf = a.effect.getKeyframes();
    const sx = kf.map((k) => Number(/scale\(([\d.]+)/.exec(k.transform)?.[1] ?? 1));
    return { n: kf.length, widest: Math.max(...sx) / Math.max(1, sx[0]), away: Math.abs(parseFloat(/translate\((-?[\d.]+)/.exec(kf[0].transform)?.[1] ?? 0)), end: kf.at(-1).transform };
  }, null, { timeout: 5000, polling: 'raf' }).then((h) => h.jsonValue());
  expect(move.n > 20 && move.away > 20 && move.widest < 1.05 && /^translate\(0(\.0+)?px, 0(\.0+)?px\) scale\(1(\.0+)?, 1(\.0+)?\)$/.test(move.end), `the tab pill glides: ${JSON.stringify(move)}`);
  // A Segmented pill does the same.
  await page.locator('[data-new-trade]:visible').first().click();
  await page.waitForFunction(() => document.querySelector('[data-sheet]') && !document.querySelector('[data-glass-drop]'), null, { timeout: 10000 });
  await page.locator('[data-sheet] button:has-text("Trade without a plan")').click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(400);
  const seg = page.locator('[data-sheet] [data-option-index]').first();
  if (await seg.count()) {
    const host = seg.locator('xpath=..');
    await host.locator('[data-option-index="0"]').click();
    await page.waitForTimeout(700);
    await host.locator('[data-option-index="1"]').click();
    const n = await host.evaluate((h) => { const a = h.querySelector('[data-segmented-pill]')?.getAnimations().find((x) => x.effect.getKeyframes().length > 2) ?? h.querySelector('[data-segmented-pill]')?.getAnimations()[0]; return a?.effect.getKeyframes().length ?? 0; });
    const all = await host.evaluate((h) => (h.querySelector('[data-segmented-pill]')?.getAnimations() ?? []).map((a) => `${a.constructor.name}:${a.transitionProperty ?? a.id}:${a.effect.getKeyframes().length}`).join(','));
    expect(n > 20, `a Segmented pill moves as a drop (${n} keyframes; ${all})`);
  }
  // An ordinary bordered control is glass: a lit rim and a sheen over its own colours, and a squeeze on press.
  const ctl = await page.evaluate(() => {
    const b = [...document.querySelectorAll('[data-sheet] button.border')].find((x) => !x.dataset.lgOn && x.offsetParent);
    if (!b) return null;
    const cs = getComputedStyle(b);
    return { image: cs.backgroundImage, shadow: cs.boxShadow };
  });
  expect(ctl && /radial-gradient/.test(ctl.image) && /inset/.test(ctl.shadow), `a bordered control is glass: ${JSON.stringify(ctl)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check("What's new: Settings → Updates opens the notes for this release as a glass window, and Got it closes them; a browser tab never opens them by itself", async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(2500);
  expect(!(await page.locator('[data-whats-new]').count()), 'not shown on its own outside the desktop app');
  await page.locator('[aria-label="Settings"]').first().click();
  await page.click('[data-settings-cat="updates"]');
  await page.click('[data-whats-new-open]');
  await page.waitForFunction(() => { const d = document.querySelector('[data-whats-new]')?.closest('[role="dialog"]'); return d && getComputedStyle(d).visibility === 'visible' && !document.querySelector('[data-glass-drop]'); }, null, { timeout: 8000 });
  const line = await page.getAttribute('[data-whats-new]', 'data-whats-new');
  expect(/^\d+\.\d+$/.test(line ?? ''), `a release line: ${line}`);
  expect((await page.locator('[data-whats-new] li').count()) >= 3, 'the points');
  await page.click('[data-whats-new-close]');
  await page.waitForFunction(() => !document.querySelector('[data-whats-new]'), null, { timeout: 6000 });
  expect(await page.evaluate(() => localStorage.getItem('signature:whats-new-seen')) === line, 'closing marks it seen');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The top bar is a capsule: the current tab says its name, the rest are icons, and it keeps its size from tab to tab', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-tab-capsule]');
  const at = () => page.evaluate(() => {
    const c = document.querySelector('[data-tab-capsule]'), r = c.getBoundingClientRect();
    return { width: Math.round(r.width), names: [...c.querySelectorAll('[data-tab-name]')].map((n) => n.textContent), icons: c.querySelectorAll('a svg').length, labelled: [...c.querySelectorAll('a')].every((a) => a.getAttribute('aria-label')), off: Math.abs((r.left + r.right) / 2 - innerWidth / 2) };
  });
  const home = await at();
  expect(home.names.join() === 'Home' && home.icons >= 9 && home.labelled, JSON.stringify(home));
  expect(home.off < 2, 'centred on the window');
  for (const [href, name] of [['/strategy', 'Strategies'], ['/calendar', 'Calendar']]) {
    await page.click(`[data-tab="${href}"]`);
    await page.waitForFunction((n) => document.querySelector('[data-tab-name]')?.textContent === n, name, { timeout: 10000 });
    const now = await at();
    expect(now.width === home.width && now.names.length === 1, `${name}: ${JSON.stringify(now)}`);
    const fits = await page.evaluate(() => { const a = document.querySelector('[data-tab][aria-current]'), i = a.querySelector('[data-tab-in]'); return i.scrollWidth <= a.clientWidth - 8; });
    expect(fits, `${name} fits its pill`);
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Moving the tabs to the top happens once in the desktop app, with one press to put them back', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'side' });
  await page.addInitScript(() => { window.signature = { isDesktop: true, platform: 'win32', windowOnScreen: async () => true, onWindowFocus: () => () => {}, setTitleBarTheme: () => {} }; });
  await page.goto(`${BASE}/calendar`);
  await page.waitForSelector('[data-nav-move]', { timeout: 8000 });
  expect(await page.locator('[data-tab-capsule]').isVisible(), 'the capsule is there');
  await page.click('[data-nav-move-back]');
  await page.waitForFunction(() => document.documentElement.dataset.rail !== 'off');
  expect(await page.evaluate(() => localStorage.getItem('signature:nav-capsule')) === '1', 'only once');
  await page.reload();
  await page.waitForTimeout(1200);
  expect(await page.locator('[data-nav-move]').count() === 0 && await page.evaluate(() => document.documentElement.dataset.rail !== 'off'), 'and it stays on the side');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The bar switches: one choice of trades for every screen, R or dollars, and the eye hides money everywhere', async () => {
  const { page, errors } = await open({ width: 1600, height: 900 }, { nav: 'top', sidebar: 'everywhere' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-bar-world="real"]');
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('signature:preferences')));
  await page.click('[data-bar-world="real"]');
  expect((await saved()).dashWorld === 'real', 'Live is the journal\'s filter');
  await page.goto(`${BASE}/calendar`);
  await page.waitForSelector('[data-bar-world="real"][aria-pressed="true"]', { timeout: 8000 });
  await page.click('[data-bar-world="all"]');
  await page.click('[data-bar-unit="money"]');
  await page.waitForSelector('[data-bar-unit="r"]');
  await page.click('[data-bar-unit="r"]');
  // No dollar figure readable, on screens that never marked their money too.
  const bare = () => page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => !e.closest('script, [data-money], [data-money-auto]') && /\$\s?\d/.test([...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(''))).map((e) => e.textContent.slice(0, 40)));
  await page.click('[data-bar-eye]:visible');
  for (const path of ['/dashboard', '/analytics', '/calendar', '/prop', '/review/week', '/']) {
    await page.goto(BASE + path);
    await page.waitForTimeout(1500);
    const b = await bare();
    expect(!b.length, `${path} still shows ${b.slice(0, 3).join(' | ')}`);
    expect(await page.locator('[data-bar-eye]:visible').count() === 1, `the eye is on ${path}`);
  }
  await page.click('[data-bar-eye]:visible');
  await page.waitForFunction(() => !document.querySelector('[data-money-auto]'));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The top tabs fade at their ends only when they scroll: a fitting strip carries no mask, so the active tab keeps its glass', async () => {
  const { page, errors } = await open({ width: 1180, height: 800 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/journal`);
  await page.waitForTimeout(1500);
  const at = () => page.evaluate(() => { const n = document.querySelector('nav[data-tabs]'); return { scrolls: n.scrollWidth > n.clientWidth + 1, mask: getComputedStyle(n).maskImage || getComputedStyle(n).webkitMaskImage }; });
  for (const w of [1180, 1000, 760, 560]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(400);
    const r = await at();
    expect(r.scrolls ? r.mask !== 'none' : r.mask === 'none', `at ${w}px: scrolls ${r.scrolls}, mask ${r.mask}`);
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Glass edge cases: forced colours turn glass and the wallpaper off; the system Reduce motion stills the wallpaper; print shows neither', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => localStorage.setItem('signature:wallpaper', 'ribbon'));
  await page.goto(`${BASE}/dashboard`);
  await page.waitForFunction(() => document.querySelectorAll('[data-lg-on]').length >= 3 && document.querySelector('canvas[data-wallpaper]'), null, { timeout: 10000 });
  // Printed: no wallpaper, no glass layers.
  await page.emulateMedia({ media: 'print' });
  // Asked until it holds: the wallpaper canvas and a glass panel can be swapped for new ones between two reads.
  expect(await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas[data-wallpaper]'); const glass = document.querySelector('[data-lg-on]');
    return canvas && glass && getComputedStyle(canvas).display === 'none' && getComputedStyle(glass, '::before').display === 'none';
  }, null, { timeout: 5000 }).then(() => true, () => false), 'print: plain surfaces');
  await page.emulateMedia({ media: 'screen' });
  // The system's Reduce motion: the wallpaper holds one still frame.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.querySelector('canvas[data-wallpaper]')?.dataset.wallpaperFps === '0', null, { timeout: 4000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // Forced colours (a Windows contrast theme): no glass, no wallpaper.
  await page.emulateMedia({ forcedColors: 'active' });
  await page.waitForFunction(() => !document.querySelector('[data-lg-on]') && !document.querySelector('canvas[data-wallpaper]'), null, { timeout: 6000 });
  await page.emulateMedia({ forcedColors: 'none' });
  await page.waitForFunction(() => document.querySelectorAll('[data-lg-on]').length >= 3, null, { timeout: 10000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Content under the bar: with Liquid glass a page scrolls beneath a frosted title bar; Classic keeps the hard edge', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'side', glassStyle: 'liquid' });
  await page.goto(`${BASE}/goals`);
  await page.waitForFunction(() => document.querySelectorAll('[data-lg-on]').length >= 2, null, { timeout: 10000 });
  const at = () => page.evaluate(() => {
    const h = document.querySelector('header.titlebar-drag'); const n = document.querySelector('[data-titlebar-space]').nextElementSibling;
    return { bar: h.offsetHeight, top: n.getBoundingClientRect().top, pad: parseFloat(getComputedStyle(n).paddingTop), frost: getComputedStyle(h, '::before').backdropFilter, z: getComputedStyle(h).zIndex };
  });
  const l = await at();
  expect(l.top === 0 && l.pad === l.bar && /blur/.test(l.frost) && l.z === '30', `the page starts under the bar, padded back down: ${JSON.stringify(l)}`);
  await page.evaluate(() => { const k = 'signature:preferences'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), glassStyle: 'classic' })); });
  await page.reload(); await page.waitForTimeout(1200);
  const c = await at();
  expect(c.top === c.bar && c.frost === 'none', `Classic: below the bar, as before: ${JSON.stringify(c)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Launch: /?launch=1 goes straight to the start screen on the server, so the welcome is never shown on Trades and then wiped', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side' });
  const host = new URL(BASE).hostname;
  await page.context().addCookies([{ name: 'signature_start', value: 'dashboard', domain: host, path: '/' }]);
  const res = await page.goto(`${BASE}/?launch=1`);
  const chain = []; for (let r = res.request(); r; r = r.redirectedFrom()) chain.unshift(new URL(r.url()).pathname);
  expect(new URL(page.url()).pathname === '/dashboard', `landed on ${page.url()}`);
  expect(chain[0] === '/' && chain.at(-1) === '/dashboard', `one server redirect: ${chain.join(' → ')}`);
  await page.context().addCookies([{ name: 'signature_start', value: 'board', domain: host, path: '/' }]);
  await page.goto(`${BASE}/?launch=1`);
  expect(new URL(page.url()).pathname === '/', 'a Trades start screen stays on Trades');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Daily welcome: RICH / RISK behind it on a solid ground, Home never showing; the theme alone when picked in Settings', async () => {
  for (const welcomeWord of [true, false]) {
    const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'side', __welcome: true, welcomeWord });
    await page.evaluate(() => localStorage.removeItem('signature:welcome-day'));
    await page.goto(`${BASE}/dashboard`);
    await page.waitForSelector('[data-daily-welcome]', { timeout: 8000 });
    await page.waitForTimeout(4200);
    const s = await page.evaluate(() => {
      const w = document.querySelector('[data-daily-welcome]'); const k = w.querySelector('[data-welcome-word]');
      return { bg: getComputedStyle(w).backgroundColor, opacity: getComputedStyle(w).opacity, word: k ? Number(getComputedStyle(k).opacity) : null, letters: k?.querySelectorAll('[data-rich-risk] path').length ?? 0 };
    });
    expect(/^rgb\(/.test(s.bg) && s.opacity === '1', `solid: ${JSON.stringify(s)}`);
    expect(welcomeWord ? s.letters === 6 && s.word > 0.9 : s.word === null, `the letters ${welcomeWord ? 'there, clear' : 'gone'}: ${JSON.stringify(s)}`);
    await page.context().close();
    expect(!errors.length, errors.join(' | '));
  }
});

await check('Daily welcome: figures that will not load never cost the day — it opens without them, on top', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side', __welcome: true });
  await page.route('**/api/welcome?**', (route) => route.fulfill({ status: 500, body: 'boom' }));
  await page.evaluate(() => { localStorage.removeItem('signature:welcome-day'); localStorage.removeItem('signature:morning-day'); });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-daily-welcome] [data-welcome-unavailable]', { timeout: 12000 });
  expect(await page.locator('[data-welcome-total]').count() === 0, 'no made-up figures');
  const top = await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('[data-daily-welcome]') != null);
  expect(top, 'the welcome is on top');
  expect(await page.evaluate(() => localStorage.getItem('signature:welcome-day')) == null, 'not marked the moment it opens: a launch redirect can still wipe it');
  await page.waitForTimeout(5400);
  expect(await page.evaluate(() => localStorage.getItem('signature:welcome-day')) === await page.evaluate(() => new Date().toLocaleDateString('en-CA')), 'the day is marked once it has been on screen');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Daily welcome: started with Windows — on screen but never focused — it still opens, on top of the morning check-in', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  // The desktop window as Windows leaves it after a login start: shown, not minimized, never given focus.
  await ctx.addInitScript(() => {
    Object.defineProperty(document, 'hasFocus', { value: () => false });
    window.signature = { isDesktop: true, platform: 'win32', windowOnScreen: async () => true, onWindowFocus: () => () => {}, setTitleBarTheme: () => {} };
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
  await page.goto(`${BASE}/dashboard`);
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/welcome-day|morning/i.test(k)) localStorage.removeItem(k); });
  await page.reload();
  const shown = await page.waitForSelector('[data-daily-welcome]', { timeout: 8000 }).then(() => true, () => false);
  expect(shown, 'the welcome opened with no focus and no click');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('[data-daily-welcome]') != null), 'it is on top');
  await ctx.close();
  expect(!errors.length, errors.join(' | '));
});

await check('Title bar: the New trade plus sits on the button\'s centre line', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'top' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('header [data-new-trade] [data-new-plus]');
  const d = await page.evaluate(() => {
    const a = document.querySelector('header [data-new-trade]').getBoundingClientRect();
    const p = document.querySelector('header [data-new-trade] [data-new-plus]').getBoundingClientRect();
    return Math.abs((a.top + a.bottom) / 2 - (p.top + p.bottom) / 2);
  });
  expect(d < 0.6, `off centre by ${d.toFixed(2)}px`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Morning check-in: no pop-up by default — it waits in the title bar', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  // A weekday (it never asks on Saturday), a fresh day, no welcome in the way.
  await ctx.addInitScript(() => {
    Date.prototype.getDay = function () { return 3; };
    try { localStorage.setItem('signature:welcome-day', new Date().toLocaleDateString('en-CA')); localStorage.removeItem('signature.checkin.asked'); } catch {}
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(2500);
  expect(await page.locator('text=Skip today').count() === 0, 'no pop-up');
  expect(await page.getByText('Morning check-in').count() > 0, 'still in the title bar');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('signature:preferences') || '{}').checkInPopup) !== true, 'off unless chosen');
  await ctx.close();
  expect(!errors.length, errors.join(' | '));
});

await check('Home: the backtest day control shows whatever the filter — Real only included', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side', dashWorld: 'real', dashAccounts: [] });
  await page.goto(`${BASE}/dashboard`);
  await page.locator('text=Skip today').click({ timeout: 3000 }).catch(() => {});
  await page.waitForSelector('[data-replay-control]:visible', { timeout: 8000 });
  expect(await page.locator('[data-replay-control]:visible').count() >= 1, 'Plan replay day (or the active day) is in the header under Real only');
  expect(!errors.length, errors.join('; '));
  await page.context().close();
});

await check('Journal: a template page closes its day\'s Journal ring, and the page says so (a weekend page says it is outside the rings)', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side' });
  const mk = (day) => page.evaluate(async (day) => (await (await fetch('/api/journal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ day, title: `No trade — ${day}`, body: '<h3>Why I stayed out</h3><p>Chop.</p>', pinned: false }) })).json()), day);
  const wk = await mk('2026-12-07'); const we = await mk('2026-12-06');
  const rings = await page.evaluate(async () => (await (await fetch('/api/consistency?today=2026-12-07&from=2026-12-07')).json()).today.rings);
  expect(rings.review === 'done', `the Journal ring closed: ${JSON.stringify(rings)}`);
  await page.goto(`${BASE}/journal?page=${wk.id}`);
  expect(/Closes this day/.test(await page.waitForSelector('[data-ring-note]').then((e) => e.innerText())), 'the page says it counts');
  await page.goto(`${BASE}/journal?page=${we.id}`);
  expect(await page.waitForSelector('[data-ring-note="off"]', { timeout: 5000 }).then(() => true, () => false), 'a weekend page: outside the rings');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Glass: Liquid by default — frosted cards that take the wallpaper colour, a card lights under the pointer without moving; Solid and Classic from Settings, kept on reload', async () => {
  const { page, errors } = await open({ width: 1600, height: 1000 }, { nav: 'side' });
  await page.goto(`${BASE}/dashboard`);
  // Its glass is drawn once the page is running: until then its rim is the plain one, always lit.
  await page.waitForSelector('[data-dash-tile="pf"][data-rim]');
  expect(await page.evaluate(() => document.documentElement.dataset.glass) === 'liquid', 'Liquid unless chosen otherwise');
  const tile = page.locator('[data-dash-tile="pf"]');
  const box = await tile.boundingBox();
  await page.mouse.move(2, 2);
  const rimOff = await tile.evaluate((e) => getComputedStyle(e, '::before').visibility);
  await page.mouse.move(box.x + 40, box.y + 30); await page.mouse.move(box.x + 80, box.y + 40);
  // Lit when it is drawn, however slow the machine: then at rest.
  await page.waitForFunction((off) => getComputedStyle(document.querySelector('[data-dash-tile="pf"]'), '::before').visibility !== off, rimOff, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(800);
  const hovered = await tile.evaluate((e) => ({ t: getComputedStyle(e).translate, rim: getComputedStyle(e, '::before').visibility }));
  expect(/^(none|0px)$/.test(hovered.t) && rimOff === 'hidden' && hovered.rim === 'visible', `the rim lights, nothing jumps: ${rimOff} → ${JSON.stringify(hovered)}`);
  expect(await page.evaluate(() => { const h = document.querySelector('[data-dash-hero]'), c = h.matches('.lg-card') ? h : h.querySelector('.lg-card'); return !!c?.querySelector(':scope > [data-card-glass] > canvas') && getComputedStyle(c).backdropFilter === 'none'; }), 'a card is soft frosted glass, drawn');

  await page.locator('[aria-label="Settings"]').first().click();
  await page.fill('[data-settings-search]', 'glass');
  await page.click('[data-settings-cat="appearance"]');
  await page.click('[data-glass-choice="solid"]');
  expect(await page.evaluate(() => document.documentElement.dataset.glass) === 'solid', 'Solid applied at once');
  await page.keyboard.press('Escape');
  await page.reload(); await page.waitForSelector('[data-dash-hero]');
  const solid = await page.evaluate(() => ({ g: document.documentElement.dataset.glass, f: getComputedStyle(document.querySelector('[data-dash-hero]')).backdropFilter }));
  expect(solid.g === 'solid' && solid.f === 'none', `Solid kept after a reload, no blur: ${JSON.stringify(solid)}`);
  const ground = await page.evaluate(() => getComputedStyle(document.querySelector('[data-dash-hero]')).backgroundColor);
  expect(!/rgba\(.*, 0\.\d+\)/.test(ground), `Solid is opaque: ${ground}`);

  await page.evaluate(() => { const k = 'signature:preferences'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), glassStyle: 'classic' })); });
  await page.reload(); await page.waitForSelector('[data-dash-hero]');
  expect(await page.evaluate(() => document.documentElement.dataset.glass) === 'classic', 'Classic from the first paint');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Calendar: a week total per row; Play dims the month, lights its days in order and puts it back; Esc stops it', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'side' });
  await page.goto(`${BASE}/calendar?account=Demo&month=2026-02`);
  await page.waitForSelector('[data-cal-grid]');
  const weeks = await page.locator('[data-cal-week]').count();
  expect(weeks >= 4, `a week cell per row: ${weeks}`);
  expect(/R|\$/.test(await page.locator('[data-cal-week="1"]').innerText()), 'the week has a total');
  const bar = await page.locator('[data-month-play-button]').evaluate((e) => e.parentElement.parentElement.getBoundingClientRect().height);
  await page.click('[data-month-play-button]');
  await page.waitForTimeout(1600);
  const mid = await page.evaluate(() => {
    const g = document.querySelector('[data-cal-grid]');
    return { playing: g.hasAttribute('data-playing'), lit: g.querySelectorAll('[data-cal-day][data-lit]').length, days: g.querySelectorAll('[data-cal-day]').length };
  });
  expect(mid.playing && mid.lit > 0 && mid.lit < mid.days, `part way through: ${JSON.stringify(mid)}`);
  await page.waitForSelector('[data-month-play-total]');
  const barNow = await page.locator('[data-month-play-button]').evaluate((e) => e.parentElement.parentElement.getBoundingClientRect().height);
  expect(Math.abs(barNow - bar) < 1, `the bar does not reflow while it plays: ${bar} → ${barNow}`);
  await page.keyboard.press('Escape');
  const after = await page.evaluate(() => { const g = document.querySelector('[data-cal-grid]'); return g.hasAttribute('data-playing') || g.querySelectorAll('[data-lit]').length > 0; });
  expect(!after, 'Esc puts the month back');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Trade chart: the position drawn from its prices; a price file brings candles, charts the other trades it covers, zooms, pans and goes 5-minute', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'side' });
  await page.goto(`${BASE}/dashboard`);
  const ids = await page.evaluate(async () => {
    const all = await fetch('/api/trades').then((r) => r.json());
    const list = (Array.isArray(all) ? all : all.trades).filter((t) => t.account === 'Demo' && /^2026-02-0[6-7]/.test(t.date));
    const out = [];
    for (const t of list) {
      const f = new FormData();
      f.append('trade', JSON.stringify({ ...t, entry_price: 20200, stop_loss: 20180, take_profit: 20250, exit_price: 20226.25, entry_time: '08:30', exit_time: '09:10', direction: 'Long' }));
      const r = await fetch(`/api/trades/${encodeURIComponent(t.id)}`, { method: 'PUT', body: f });
      if (r.ok) out.push(t.id);
    }
    return out;
  });
  expect(ids.length >= 2, `two trades priced: ${ids.length}`);
  await page.goto(`${BASE}/trade/${encodeURIComponent(ids[0])}`);
  await page.waitForSelector('[data-trade-chart="position"]');
  expect(await page.locator('[data-trade-chart="position"] [data-chart-box="target"]').count() === 1
    && await page.locator('[data-trade-chart="position"] [data-chart-box="stop"]').count() === 1, 'target and stop boxes without any candles');
  expect(/2\.50R/.test(await page.locator('[data-trade-chart="position"]').innerText()), 'the target reads 2.50R');

  // A file of one-minute bars over both days, 06:00 to 11:00.
  const lines = ['time,open,high,low,close'];
  for (const day of ['2026-02-06', '2026-02-07']) {
    let px = 20190;
    for (let m = 0; m <= 300; m++) {
      const c = px + Math.sin(m / 7) * 2 + 0.2; const hh = String(6 + Math.floor(m / 60)).padStart(2, '0'); const mm = String(m % 60).padStart(2, '0');
      lines.push(`${day} ${hh}:${mm}:00,${px.toFixed(2)},${(Math.max(px, c) + 1).toFixed(2)},${(Math.min(px, c) - 1).toFixed(2)},${c.toFixed(2)}`);
      px = c;
    }
  }
  await page.setInputFiles('[data-chart-file]', { name: 'nq-1m.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });
  await page.waitForSelector('[data-trade-chart][data-chart-tf="1"]', { timeout: 10000 });
  const bars = Number(await page.locator('[data-trade-chart]').first().getAttribute('data-trade-chart'));
  expect(bars > 100, `candles: ${bars}`);
  expect(/Also charted \d+ other/.test(await page.locator('[data-chart-msg]').innerText().catch(() => '')), 'the other trades in the file were charted too');
  const other = await page.evaluate(async (id) => (await fetch(`/api/trades/${encodeURIComponent(id)}`).then((r) => r.json())), ids[1]);
  expect(other != null, 'the other trade is still there');
  expect(await page.locator('[data-chart-entry]').count() === 1 && await page.locator('[data-chart-exit]').count() === 1, 'entry and exit marked');

  const svg = page.locator('[data-trade-chart] svg').first();
  const b = await svg.boundingBox();
  const before = await svg.getAttribute('data-chart-view');
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.5);
  expect(await page.locator('[data-chart-crosshair]').count() === 1, 'a crosshair under the pointer');
  await page.mouse.wheel(0, -400); await page.waitForTimeout(150);
  const zoomed = await svg.getAttribute('data-chart-view');
  const width = (v) => { const [a, z] = v.split('-').map(Number); return z - a; };
  expect(width(zoomed) < width(before), `the wheel zooms in: ${before} → ${zoomed}`);
  await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.75, b.y + b.height * 0.5, { steps: 6 }); await page.mouse.up();
  const panned = await svg.getAttribute('data-chart-view');
  expect(panned !== zoomed && width(panned) === width(zoomed), `drag pans: ${zoomed} → ${panned}`);
  await page.click('[data-chart-fit]');
  expect(await svg.getAttribute('data-chart-view') === before, 'Fit shows every bar again');
  await page.click('[data-chart-tf-option="5"]');
  const five = Number(await page.locator('[data-trade-chart]').first().getAttribute('data-trade-chart'));
  expect(Math.abs(five - Math.ceil(bars / 5)) <= 2, `5-minute bars: ${bars} → ${five}`);
  await page.click('[data-replay-start]');
  await page.waitForTimeout(600);
  expect(await page.locator('[data-replay-status]').count() === 1, 'replay runs on the 5-minute bars');
  await page.keyboard.press('Escape');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Account wizard: a prop evaluation from a firm and a size, its rules shown, added to the hub; your own money with a starting balance', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'side' });
  await page.goto(`${BASE}/prop`);
  const before = await page.locator('[data-prop-card]').count();
  await page.getByText('Add account').first().click();
  await page.waitForSelector('[data-account-wizard="firm"]');
  await page.click('[data-wizard-firm="Lucid Trading"]');
  await page.waitForSelector('[data-account-wizard="plan"]');
  await page.locator('[data-wizard-plan]').nth(1).click();
  await page.waitForSelector('[data-account-wizard="details"]');
  expect(/\$50,000/.test(await page.locator('[data-wizard-details]').innerText()), 'the 50K plan\'s balance');
  await page.click('[data-wizard-all-rules]');
  expect(await page.locator('[data-wizard-details] [data-rules-form]').count() === 1, 'every rule editable');
  await page.fill('[data-rule="max_drawdown"]', '2100');
  await page.fill('[data-wizard-label]', 'LUCID-E2E');
  await page.getByText('Add account', { exact: true }).last().click();
  await page.waitForSelector('[data-wizard-done]');
  await page.keyboard.press('Escape');
  await page.waitForFunction((n) => document.querySelectorAll('[data-prop-card]').length === n + 1, before, { timeout: 5000 });
  const acc = await page.evaluate(async () => (await fetch('/api/prop').then((r) => r.json())).accounts.find((a) => a.account.label === 'LUCID-E2E')?.account);
  expect(acc && acc.max_drawdown === 2100 && acc.start_balance === 50000 && acc.firm === 'Lucid Trading', `saved with the edit: ${JSON.stringify(acc && { dd: acc.max_drawdown, b: acc.start_balance, f: acc.firm })}`);

  await page.locator('[aria-label="Settings"]').first().click();
  await page.click('[data-settings-add-account]');
  await page.waitForSelector('[data-account-wizard="kind"]');
  await page.click('[data-wizard-kind="demo"]');
  await page.fill('[data-wizard-amount]', '10000');
  await page.getByText('Set it up').click();
  await page.waitForSelector('[data-wizard-done]');
  const cash = await page.evaluate(async () => (await fetch('/api/cash').then((r) => r.json())).filter((c) => c.account === 'Demo' && c.amount === 10000 && c.kind === 'deposit').length);
  expect(cash === 1, `the starting balance is a deposit: ${cash}`);
  expect(await page.evaluate(() => localStorage.getItem('signature.lastAccount')) === 'Demo', 'new trades start on Demo');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Share: the month card draws from the calendar, steps to a week and a day, goes square, and saves a PNG', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'side' });
  await page.goto(`${BASE}/calendar?account=Demo&month=2026-02`);
  await page.click('[data-share-open="month"]');
  await page.waitForSelector('[data-share-sheet]');
  const drawn = () => page.waitForFunction(() => {
    const c = document.querySelector('[data-share-canvas]');
    if (!c || !c.width) return false;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let lit = 0; for (let i = 0; i < d.length; i += 4 * 997) if (d[i] + d[i + 1] + d[i + 2] > 40) lit++;
    return lit > 50 ? { w: c.width, h: c.height } : false;
  }, null, { timeout: 8000 }).then((h) => h.jsonValue());
  const wide = await drawn();
  expect(wide.w === 1600 && wide.h === 900, `wide card: ${JSON.stringify(wide)}`);
  const figs = await page.evaluate(() => fetch('/api/share?period=month&day=2026-02-01&account=Demo').then((r) => r.json()));
  expect(figs.label === 'February 2026' && figs.taken > 0 && figs.days.length === 28, `the month's figures: ${figs.label} ${figs.taken} ${figs.days?.length}`);
  await page.click('[data-share-period] [data-option="week"]');
  await page.click('[data-share-period] [data-option="day"]');
  await page.click('[data-share-format] [data-option="square"]');
  const sq = await drawn();
  expect(sq.w === 1080 && sq.h === 1080, `square card: ${JSON.stringify(sq)}`);
  await page.click('[data-share-period] [data-option="month"]');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('[data-share-save]')]);
  expect(dl.suggestedFilename() === 'Signature-2026-02.png', `file name: ${dl.suggestedFilename()}`);
  await page.waitForSelector('[data-share-done]');
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('signature:preferences')).shareFormat);
  expect(kept === 'square', `the format is remembered: ${kept}`);
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-share-open="week"]');
  const head = await page.evaluate(() => { const b = document.querySelector('[data-share-open="week"]').getBoundingClientRect(); return b.right <= window.innerWidth && b.width > 0; });
  expect(head, 'the dashboard\'s Share sits inside the window');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('One trade on several accounts: picked in New trade, one trade with the money of both, its own share on each, and nothing extra with one account', async () => {
  const j = (u, method, body) => fetch(`${BASE}${u}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const made = [];
  for (const label of ['COPY-1', 'COPY-2']) made.push((await j('/api/prop', 'POST', { preset: 1, label, started_on: '2026-01-05', journal_account: 'Funded' })).account.id);
  const { page, errors } = await openNewTrade({ decisionSeconds: 90 });
  await page.locator('[data-context="account"] [data-option="Backtest (FX Replay)"]').click();
  expect(await page.locator('[data-also-on]').count() === 0, 'nothing to copy a backtest to');
  await page.locator('[data-context="account"] [data-option="Funded"]').click();
  await page.waitForSelector('[data-also-on]');
  expect(await page.locator('[data-also][aria-pressed="true"]').count() === 0, 'nothing is picked for you');
  await page.click('[data-also="Funded|copy-1"]');
  await page.click('[data-also="Funded|copy-2"]');
  for (const k of ['2', '2', '2', '2', 'l', 'a']) await page.keyboard.press(k);
  await gateAndR(page);
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step][data-decision="take"]');
  expect(/COPY-2/.test(await page.locator('[data-also-line]').innerText()), 'the outcome step says where else it is');
  const t = await page.evaluate(async () => (await (await fetch('/api/trades?pending=1')).json()).find((x) => x.account_label === 'COPY-1'));
  expect(t && t.copies?.length === 1 && t.copies[0].account_label === 'COPY-2', `one trade, on both: ${JSON.stringify(t?.copies)}`);
  await page.evaluate(async (t) => { const f = new FormData(); f.append('trade', JSON.stringify({ ...t, status: 'Settled', outcome: 'Win', outcome_at: new Date().toISOString(), r_multiple: 2, pnl_dollars: 500, contracts: 2, explanation: 'x'.repeat(200), lesson: 'y'.repeat(200) }));
    const r = await fetch(`/api/trades/${t.id}`, { method: 'PUT', body: f }); if (!r.ok) throw new Error(await r.text()); }, t);
  await page.goto(`${BASE}/trade/${t.id}`);
  await page.waitForSelector('[data-trade-accounts="2"]');
  expect(/1,000\.00/.test(await page.locator('[data-trade-accounts-total]').innerText()), 'both accounts together');
  const size = page.locator('[data-trade-account="Funded|copy-2"] input').first();
  await size.fill('1'); await size.press('Enter');
  await page.waitForFunction(() => /750\.00/.test(document.querySelector('[data-trade-accounts-total]')?.textContent ?? ''), null, { timeout: 5000 });
  await page.waitForFunction(() => [...document.querySelectorAll('[data-money]')].filter((e) => /750\.00/.test(e.textContent)).length >= 2, null, { timeout: 8000 });
  for (const [id, want] of [[made[0], 500], [made[1], 250]]) {
    const row = await page.evaluate((i) => fetch(`/api/prop/${i}`).then((r) => r.json()), id);
    expect(row.trades.length === 1 && row.trades[0].pnl === want, `its own share: ${JSON.stringify(row.trades)}`);
  }
  await page.context().close();
  expect((await fetch(`${BASE}/api/trades/${t.id}?purge=1`, { method: 'DELETE' })).ok, 'the trade and its copies are gone for the checks after this one');
  for (const id of made) await fetch(`${BASE}/api/prop/${id}`, { method: 'DELETE' });
  expect(!errors.length, errors.join(' | '));
});

await check('No-trade day: one tap from the Today panel, on the calendar and the day, in no figure, and gone when removed', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'side', sidebar: 'everywhere' });
  // A quiet day of this month (or today): none of the sample trades on it.
  const today = new Date().toLocaleDateString('en-CA');
  await page.goto(`${BASE}/calendar`);
  const day = await page.evaluate((t) => { const d = [...document.querySelectorAll('[data-cal-none]')].map((e) => e.dataset.calNone).filter((x) => x <= t); return d[d.length - 1] ?? null; }, today);
  expect(day, 'an empty day in the month');
  const figures = () => page.evaluate(() => document.querySelector('[data-month-figures]').innerText.replace(/ · \d+ no-trade/, '').replace(/\d+ no-trade days?/, 'Nothing traded'));
  const before = await figures();
  await page.click(`[data-cal-none="${day}"]`);
  await page.waitForSelector('[data-no-trade="ask"]', { timeout: 8000 });
  await page.getByRole('radio', { name: 'No setup', exact: true }).click();
  await page.waitForSelector('[data-no-trade="saved"]');
  await page.fill('[aria-label="A line about the no-trade day"]', 'Range all morning');
  await page.keyboard.press('Enter');
  await page.waitForFunction((d) => fetch(`/api/no-trade?day=${d}`).then((r) => r.json()).then((j) => j.entry?.note === 'Range all morning'), day, { timeout: 5000 });
  await page.goto(`${BASE}/calendar`);
  await page.waitForSelector(`[data-cal-none="${day}"][data-cal-sat-out="No setup"]`);
  expect(await figures() === before, 'the month\'s figures did not move');
  await page.goto(`${BASE}/day?day=${day}`);
  await page.click('[data-no-trade] [data-no-trade-remove]');
  await page.waitForSelector('[data-no-trade="ask"]');
  await page.goto(`${BASE}/calendar`);
  await page.waitForSelector(`[data-cal-none="${day}"]`);
  expect(await page.locator('[data-cal-sat-out]').count() === 0, 'removed from the calendar');
  // Today's panel: the same entry, small.
  const todayState = await page.evaluate((d) => fetch(`/api/no-trade?day=${d}`).then((r) => r.json()), today);
  if (!todayState.traded) {
    const opener = page.locator('[data-today="open"] [data-no-trade="open"]');
    if (await opener.count()) {
      await opener.click();
      await page.locator('[data-today="open"]').getByRole('radio', { name: 'News', exact: true }).click();
      await page.waitForSelector('[data-today="open"] [data-no-trade="saved"]');
      await page.click('[data-today="open"] [data-no-trade-remove]');
      await page.waitForSelector('[data-today="open"] [data-no-trade="open"]');
    }
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Payout: marked paid it plays once, with the same totals as the hub; asked for only, or an old one, it does not', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'side' });
  await page.goto(`${BASE}/prop`);
  const today = new Date().toLocaleDateString('en-CA');
  const id = await page.evaluate(async (d) => (await fetch('/api/prop', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ firm: 'Lucid Trading', plan: '50K', label: 'PAYOUT-E2E', phase: 'funded', journal_account: 'Funded', started_on: d, start_balance: 50000, max_drawdown: 2000, payout_split: 0.9 }) }).then((r) => r.json())).account?.id, today);
  expect(id, 'the funded account was made');
  await page.goto(`${BASE}/prop/${id}?tab=payouts`);
  await page.waitForSelector('[data-log-payout]');
  await page.fill('[aria-label="Payout amount"]', '1000');
  await page.getByText('Log payout', { exact: true }).click();
  await page.waitForSelector('[data-payouts="1"]');
  await page.waitForTimeout(500);
  expect(await page.locator('[data-payout-moment]').count() === 0, 'only asked for: nothing plays');
  await page.getByText('Paid', { exact: true }).first().click();
  await page.waitForSelector('[data-payout-moment]', { timeout: 6000 });
  await page.waitForFunction(() => document.querySelector('[data-payout-amount-shown]')?.textContent === '$900.00', null, { timeout: 6000 });
  const hub = await page.evaluate(() => fetch('/api/prop').then((r) => r.json()).then((j) => j.ledger));
  const facts = await page.textContent('[data-payout-facts]');
  expect(facts.includes(`$${Math.round(hub.received).toLocaleString('en-US')}received in all`), `the hub's total: ${facts} vs ${hub.received}`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-payout-moment]', { state: 'detached', timeout: 4000 });
  // An old one typed in to catch up.
  await page.fill('[aria-label="Payout date"]', '2025-01-10');
  await page.fill('[aria-label="Payout amount"]', '500');
  await page.getByText('Already paid', { exact: true }).click();
  await page.getByText('Log payout', { exact: true }).click();
  await page.waitForSelector('[data-payouts="2"]');
  await page.waitForTimeout(700);
  expect(await page.locator('[data-payout-moment]').count() === 0, 'an old payout does not set it off');
  await page.locator('[data-payout-play]').first().click();
  await page.waitForSelector('[data-payout-moment]');
  await page.click('[data-payout-close]');
  await page.waitForSelector('[data-payout-moment]', { state: 'detached', timeout: 4000 });
  await page.evaluate((i) => fetch(`/api/prop/${i}`, { method: 'DELETE' }), id);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Share a trade: the price replays to its result, saves as a picture and a video, on a picture of your own', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'side' });
  // A demo trade with prices, and the minutes around it as its price file.
  const id = await page.evaluate(() => fetch('/api/trades').then((r) => r.json()).then((j) => (j.trades ?? j).find((t) => t.account === 'Demo' && t.outcome === 'Win' && !t.undated).id));
  const t = await page.evaluate((i) => fetch(`/api/share/trade?id=${i}`).then((r) => r.json()), id);
  expect(t.r > 0 && t.instrument && t.label.includes(t.day.slice(0, 4)), `the trade's figures: ${JSON.stringify(t).slice(0, 200)}`);
  await page.goto(`${BASE}/trade/${id}`);
  await page.click('[data-share-open="trade"]');
  await page.waitForSelector('[data-share-replay="playing"]', { timeout: 8000 });
  await page.waitForSelector('[data-share-replay="still"]', { timeout: 12000 });
  const pixels = () => page.evaluate(() => { const c = document.querySelector('[data-share-canvas]'); return { w: c.width, h: c.height, url: c.toDataURL('image/jpeg', 0.5).length, sum: [...c.getContext('2d').getImageData(8, 8, 40, 40).data].reduce((a, b) => a + b, 0) }; });
  const before = await pixels();
  expect(before.w === 1600 && before.h === 900 && before.url > 20000, `drawn: ${JSON.stringify(before)}`);
  const [png] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('[data-share-save]')]);
  expect(png.suggestedFilename() === `Signature-${t.day}-${t.instrument}.png`, `file name: ${png.suggestedFilename()}`);
  const [vid] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('[data-share-video]')]);
  expect(/^Signature-.+\.(mp4|webm)$/.test(vid.suggestedFilename()), `video name: ${vid.suggestedFilename()}`);
  // A picture of your own behind it: added, chosen, kept, and taken away again.
  await page.click('[data-share-bg="picture"]');
  await page.waitForSelector('[data-share-pictures="0"]');
  const red = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d'); x.fillStyle = '#ff2020'; x.fillRect(0, 0, 320, 180); return c.toDataURL('image/png').split(',')[1]; });
  await page.setInputFiles('[data-share-sheet] input[type=file]', { name: 'mine.png', mimeType: 'image/png', buffer: Buffer.from(red, 'base64') });
  await page.waitForSelector('[data-share-picture][aria-pressed="true"]', { timeout: 8000 });
  await page.waitForFunction(() => { const d = document.querySelector('[data-share-canvas]').getContext('2d').getImageData(10, 10, 1, 1).data; return d[0] > 120 && d[1] < 60; }, null, { timeout: 8000 });
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('signature:preferences')));
  expect(kept.shareBackground === 'picture' && kept.sharePicture, `the picture is remembered: ${kept.shareBackground} ${kept.sharePicture}`);
  await page.hover('[data-share-picture]');
  await page.click('[aria-label="Delete picture 1"]');
  await page.getByText('Delete picture', { exact: true }).click();
  await page.waitForSelector('[data-share-pictures="0"]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-share-sheet]', { state: 'detached', timeout: 5000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Replay data: empty at first, a fetched folder imported, a day drawn on 5m and 4H with the padding left out', async () => {
  // A fetch folder as fetch-bars writes it: Sunday opening at 23:00 UTC, Monday to Friday, padding when shut.
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-fetch-'));
  const inst = path.join(src, 'bars', 'usatechidxusd');
  let p = 25000;
  for (const d of ['2025-11-02', '2025-11-03', '2025-11-04', '2025-11-05', '2025-11-06', '2025-11-07']) {
    const s0 = Date.parse(`${d}T00:00:00Z`), wd = new Date(s0).getUTCDay(), rows = ['t,o,h,l,c'];
    for (let i = 0; i < 1440; i++) {
      const t = s0 + i * 60000, h = i / 60;
      const shut = (wd === 0 && h < 23) || (wd === 5 && h >= 21.25) || (wd > 0 && wd < 5 && h >= 21.25 && h < 23);
      if (shut) { rows.push(`${t},${p},${p},${p},${p}`); continue; }
      const c = +(p + ((i * 7919) % 17) - 8).toFixed(2);
      rows.push(`${t},${p},${Math.max(p, c) + 2},${Math.min(p, c) - 2},${c}`);
      p = c;
    }
    fs.mkdirSync(path.join(inst, 'm1', '2025'), { recursive: true });
    fs.writeFileSync(path.join(inst, 'm1', '2025', `${d}.csv`), rows.join('\n') + '\n');
  }
  fs.writeFileSync(path.join(inst, 'manifest.json'), JSON.stringify({ instrument: 'usatechidxusd', fetchedWith: 'dukascopy-node 1.46.4', days: {}, empty: ['2025-11-27'] }));

  const { page, errors } = await open({ width: 1500, height: 1000 }, { nav: 'side' });
  await page.locator('[aria-label="Settings"]').first().click();
  await page.fill('[data-settings-search]', 'dukascopy');
  expect(await page.locator('[data-settings-cat="replay"]').count() === 1, 'found by name');
  await page.click('[data-settings-cat="replay"]');
  await page.waitForSelector('[data-replay-data="none"]');
  expect(await page.locator('[data-replay-step]').count() === 3 && await page.locator('[data-replay-command]').count() === 0, 'three steps, no script command');
  page.once('dialog', (d) => d.accept(src));
  await page.click('[data-replay-import]');
  await page.waitForSelector('[data-replay-data="some"]');
  const msg = await page.textContent('[data-replay-msg]');
  expect(/6 days copied in/.test(msg), `import: ${msg}`);
  const sum = (await page.textContent('[data-replay-summary]')).replace(/\s+/g, ' ');
  expect(/5 trading days/.test(sum) && /1,965 bars of padding left out/.test(sum), `summary: ${sum}`);
  await page.waitForSelector('[data-bars-chart][data-draw-ms]', { timeout: 10000 });
  const five = await page.textContent('[data-replay-day-info]');
  expect(/^267 5m candles · 45 padding/.test(five), `Friday on 5m: ${five}`);
  await page.locator('[data-replay-look] button', { hasText: '4H' }).click();
  await page.waitForFunction(() => /4H/.test(document.querySelector('[data-replay-day-info]')?.textContent ?? ''));
  const four = await page.textContent('[data-replay-day-info]');
  expect(/^6 4H candles/.test(four), `Friday on 4H: ${four}`);
  page.once('dialog', (d) => d.accept(src));
  await page.click('[data-replay-import]');
  await page.waitForFunction(() => /Nothing new/.test(document.querySelector('[data-replay-msg]')?.textContent ?? ''));
  await page.context().close();
  fs.rmSync(src, { recursive: true, force: true });
  expect(!errors.length, errors.join(' | '));
});

await check('Replay: a blind session, planned, decided on the clock, ordered with clicks, ended, then dated and logged as a backtest', async () => {
  // Three weeks of October: more than the eleven trading days a session needs (ten behind the day).
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-fetch-'));
  const m1 = path.join(src, 'bars', 'usatechidxusd', 'm1', '2025');
  fs.mkdirSync(m1, { recursive: true });
  let p = 24000;
  for (let d = Date.parse('2025-10-05T00:00:00Z'); d <= Date.parse('2025-10-31T00:00:00Z'); d += 86400000) {
    const wd = new Date(d).getUTCDay();
    if (wd === 6) continue;
    const rows = ['t,o,h,l,c'];
    for (let i = 0; i < 1440; i++) {
      const t = d + i * 60000, h = i / 60;
      if ((wd === 0 && h < 22) || (wd === 5 && h >= 21) || (h >= 21 && h < 22)) { rows.push(`${t},${p},${p},${p},${p}`); continue; }
      const c = +(p + ((i * 7919 + d / 60000) % 23) - 11).toFixed(2);
      rows.push(`${t},${p},${Math.max(p, c) + 3},${Math.min(p, c) - 3},${c}`);
      p = c;
    }
    fs.writeFileSync(path.join(m1, `${new Date(d).toISOString().slice(0, 10)}.csv`), rows.join('\n') + '\n');
  }
  const { page, errors } = await open({ width: 1500, height: 950 }, { nav: 'side' });
  const imp = await page.evaluate((folder) => fetch('/api/market-bars', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'import', folder }) }).then((r) => r.ok), src);
  expect(imp, 'the folder imported');
  await page.locator('[aria-label="Settings"]').first().click();
  await page.fill('[data-settings-search]', 'dukascopy');
  await page.click('[data-settings-cat="replay"]');
  await page.click('[data-replay-open]');
  await page.waitForURL(/\/replay$/);
  // Setup: the replay-day checks above leave a day open, and a new plan needs it closed (as anywhere).
  await page.evaluate(async () => {
    const st = await (await fetch('/api/replay')).json();
    if (st.active) await fetch('/api/replay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'close', id: st.active.id, outcome: 'C' }) });
  });
  await page.click('[data-replay-start]');
  // The plan: the existing replay plan builder, blind — no date field, no date anywhere.
  const B = '[data-replay-builder="blind"]';
  await page.waitForSelector(B);
  expect(await page.locator(`${B} [data-replay-date]`).count() === 0 && !/20\d\d|\b(January|February|March|April|June|July|August|September|October|November|December)\b/.test(await page.locator(B).innerText()), 'the builder shows no date');
  expect(await page.locator('[data-replay-play]').isDisabled(), 'no Play before the plan is locked');
  const grp = (id) => page.locator(`${B} [data-replay-group="${id}"]`);
  await grp('h4').locator('[data-option="Bull"]').click(); await grp('h1').locator('[data-option="Yes"]').click();
  await grp('taken').locator('[data-option]').last().click();
  await grp('news').locator('[data-option="None"]').click(); await grp('open').locator('[data-option="Discount"]').click();
  await grp('draw-side').locator('[data-option="Above"]').click();
  await grp('draw-level').locator('[data-option]').first().click();
  for (const k of ['a', 'b']) {
    await grp(`${k}-zones`).locator('[data-option]').first().click();
    await grp(`${k}-target`).locator('[data-option]').first().click();
    await grp(`${k}-kill`).locator('[data-option="1H closes against the bias"]').click();
  }
  expect(/Ready to lock/.test(await page.locator('[data-builder-footer]').innerText()), 'every question answered');
  await page.click('[data-lock-play]');
  await page.waitForSelector('[data-replay-builder]', { state: 'detached' });
  const locked = await page.evaluate(async () => (await (await fetch('/api/replay')).json()).active);
  expect(locked && locked.context.h4 === 'Bull' && /^2025-\d\d-\d\d$/.test(locked.replay_date), `locked as a replay day on the session's day: ${locked?.replay_date}`);
  await page.waitForTimeout(1500);
  await page.click('[data-replay-play]');
  const body = await page.locator('[data-replay-session]').innerText();
  expect(!/20\d\d|\b(January|February|March|April|June|July|August|September|October|November|December)\b/.test(body), `no date while it runs: ${body.slice(0, 200)}`);
  expect(/no spread/.test(await page.textContent('[data-replay-footer]')), 'the footer says no spread');
  // D decides (before the app-wide D, which would open the Day).
  await page.keyboard.press('d');
  await page.waitForSelector('[data-replay-decision]');
  expect(/\/replay$/.test(page.url()), 'D stayed on the Replay');
  const P = '[data-replay-decision]';
  await page.click(`${P} [data-option="Long"]`);
  for (const el of await page.locator(`${P} [data-option="2"]`).all()) await el.click();
  await page.click(`${P} [data-option="one"]`);
  await page.click('[data-replay-target="PDH/PDL"]');
  // Step 1 shows the plan's A/B cards (as the New trade form does for a replay day) and asks the scenario; nothing is picked for you.
  expect(await page.locator(`${P} [data-plan-strip]:not([data-plan-strip="none"])`).count() === 1, 'the plan strip');
  expect(await page.locator(`${P} [data-option="A"][aria-pressed="true"], ${P} [data-option="A"][aria-checked="true"]`).count() === 0, 'no scenario picked for you');
  await page.click(`${P} [data-option="A"]`);
  expect(await page.getAttribute('[data-replay-grade]', 'data-replay-grade') === 'A+', 'graded');
  await page.click('[data-replay-take]');
  await page.waitForSelector('[data-replay-placing]');
  expect(await page.locator('[data-replay-placing] [aria-pressed="true"], [data-replay-placing] [data-selected="true"]').count() === 0, 'no entry type picked for you');
  await page.click('[data-replay-placing] [data-option="market_close"]');
  const box = await page.locator('[data-replay-chart]').boundingBox();
  for (const [ys, yt] of [[0.92, 0.1], [0.95, 0.06], [0.97, 0.03]]) {
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * ys);
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * yt);
    if (await page.$eval('[data-replay-confirm]', (e) => !e.disabled)) break;
    await page.locator('[data-replay-placing] button', { hasText: 'Clear' }).click();
  }
  await page.click('[data-replay-confirm]');
  await page.waitForFunction(() => /— on\./.test(document.querySelector('[data-replay-msg]')?.textContent ?? ''));
  for (let i = 0; i < 5; i++) await page.click('[data-replay-step]');
  await page.click('[data-replay-end]');
  await page.click('[data-replay-end-yes]');
  await page.waitForSelector('[data-replay-ended]');
  const day = await page.textContent('[data-replay-day]');
  expect(/\w+ \d+, 2025/.test(day), `the date only now: ${day}`);
  const href = await page.getAttribute('[data-replay-step2]', 'href');
  const t = await page.evaluate((id) => fetch('/api/trades/' + id).then((r) => r.json()), href.split('=')[1]);
  expect(t.account === 'Backtest (FX Replay)' && t.instrument === 'NAS100' && t.decision === 'take', `a backtest: ${t.account} ${t.instrument} ${t.decision}`);
  expect(t.date.startsWith(locked.replay_date), `dated on the day played: ${t.date} ${locked.replay_date}`);
  expect(t.entry_price > t.stop_loss && t.take_profit > t.entry_price && t.exit_price != null && t.r_multiple != null, `fills: ${t.entry_price} ${t.stop_loss} ${t.take_profit} ${t.exit_price} ${t.r_multiple}`);
  expect(t.outcome_at == null, 'Step 2 left to write');
  expect(t.replay_day_id === locked.id && t.plan_scenario === 'A', `joined the replay day: ${t.replay_day_id} ${t.plan_scenario}`);
  // The day is closed with the existing step, which now shows the date.
  expect(await page.locator('[data-replay-new]').isDisabled(), 'the day is closed before the next session');
  await page.click('[data-replay-close-day]');
  await page.waitForSelector('[data-close-day]');
  expect(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.test(await page.textContent('[data-close-day] h2')), 'the close step has the date');
  await page.click('[data-day-outcomes] [data-option="A"]');
  await page.click('[data-next-day]');
  await page.waitForSelector('[data-replay-new]:not([disabled])');
  const closed = await page.evaluate(async () => (await (await fetch('/api/replay')).json()).active);
  expect(closed == null, 'the replay day is closed');
  await page.context().close();
  fs.rmSync(src, { recursive: true, force: true });
  expect(!errors.length, errors.join(' | '));
});

await check('Replay: prices from HistData dropped on the page, the chart read mid-plan with every tap kept, a trade still on after a reload, and the last day closed on the way in', async () => {
  // Three weeks of November 2021 as HistData writes them, zipped as it comes.
  const pad = (n) => String(n).padStart(2, '0');
  const rows = [];
  let p = 16000;
  for (let d = Date.parse('2021-11-08T00:00:00Z'); d <= Date.parse('2021-11-26T00:00:00Z'); d += 86400000) {
    const wd = new Date(d).getUTCDay();
    if (wd === 6) continue;
    for (let i = wd === 0 ? 1080 : 0; i < (wd === 5 ? 975 : 1440); i++) {
      if (i >= 975 && i < 1080) continue;
      const c = p + ((i * 7919 + d / 60000) % 23) - 11;
      rows.push(`${new Date(d).toISOString().slice(0, 10).replaceAll('-', '')} ${pad(Math.floor(i / 60))}${pad(i % 60)}00;${p};${Math.max(p, c) + 3};${Math.min(p, c) - 3};${c};0`);
      p = c;
    }
  }
  const { deflateRawSync } = await import('node:zlib');
  const raw = Buffer.from(rows.join('\n')), body = deflateRawSync(raw), nm = Buffer.from('DAT_ASCII_NSXUSD_M1_2021.csv');
  const l = Buffer.alloc(30), c = Buffer.alloc(46), e = Buffer.alloc(22);
  l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(body.length, 18); l.writeUInt32LE(raw.length, 22); l.writeUInt16LE(nm.length, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + nm.length, 12); e.writeUInt32LE(30 + nm.length + body.length, 16);
  const zip = Buffer.concat([l, nm, body, c, nm, e]);

  const { page, errors } = await open({ width: 1500, height: 950 }, { nav: 'side' });
  // Setup: the replay-day checks may have left a day open; this one leaves its own on purpose, below.
  await page.evaluate(async () => {
    const st = await (await fetch('/api/replay')).json();
    if (st.active) await fetch('/api/replay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'close', id: st.active.id, outcome: 'C' }) });
  });
  // The page as it is with no prices, until the first file is in.
  let empty = true;
  await page.route('**/api/replay-session', (r) => (empty && r.request().method() === 'GET' ? r.fulfill({ json: { open: null, played: 0, playable: 0, past: [] } }) : r.continue()));
  await page.goto(`${BASE}/replay`);
  await page.waitForSelector('[data-replay-home="empty"]');
  expect(await page.locator('[data-setup-step]').count() === 2, 'two steps');
  expect(/^https:\/\/www\.histdata\.com\/.*\/nsxusd\/20\d\d$/.test(await page.getAttribute('[data-setup-page]', 'href')), 'straight to that year\'s page');
  await page.setInputFiles('[data-setup-input]', { name: 'HISTDATA_COM_ASCII_EURUSD_M1_2021.zip', mimeType: 'application/zip', buffer: zip });
  await page.waitForFunction(() => /EURUSD.*NSX\/USD/.test(document.querySelector('[data-setup-result]')?.textContent ?? ''));
  empty = false;
  // Dropped anywhere on the page, not on the box.
  await page.evaluate((b64) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(b64), (x) => x.charCodeAt(0))], 'HISTDATA_COM_ASCII_NSXUSD_M1_2021.zip'));
    for (const type of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, zip.toString('base64'));
  await page.waitForSelector('[data-replay-home="ready"] [data-replay-start]:not([disabled])');
  const bell = await page.evaluate(() => fetch('/api/market-bars?day=2021-11-16&tf=5m').then((r) => r.json()));
  expect(bell.open?.t === Date.parse('2021-11-16T14:30:00Z'), `the 09:30 candle on New York's bell: ${JSON.stringify(bell.open)}`);

  const tapPlan = async () => {
    const grp = (id) => page.locator(`[data-replay-builder="blind"] [data-replay-group="${id}"]`);
    await grp('h4').locator('[data-option="Bull"]').click(); await grp('h1').locator('[data-option="Yes"]').click();
    // Reading the chart half-way through: back again, the taps are there.
    await page.keyboard.press('c');
    await page.waitForSelector('[data-replay-reading]');
    expect(!(await page.locator('[data-replay-builder="blind"]').isVisible()), 'the chart in full');
    await page.click('[data-replay-plan-open]');
    expect(await grp('h4').locator('[data-option="Bull"]').getAttribute('aria-pressed') === 'true', 'the taps were kept');
    await grp('taken').locator('[data-option]').last().click(); await grp('news').locator('[data-option="None"]').click(); await grp('open').locator('[data-option="Discount"]').click();
    await grp('draw-side').locator('[data-option="Above"]').click(); await grp('draw-level').locator('[data-option]').first().click();
    for (const k of ['a', 'b']) {
      await grp(`${k}-zones`).locator('[data-option]').first().click(); await grp(`${k}-target`).locator('[data-option]').first().click();
      await grp(`${k}-kill`).locator('[data-option="1H closes against the bias"]').click();
    }
    await page.click('[data-lock-play]');
    await page.waitForSelector('[data-replay-builder]', { state: 'detached' });
  };
  await page.click('[data-replay-start]');
  await page.waitForSelector('[data-replay-builder="blind"]');
  await tapPlan();
  await page.click('[data-replay-skip]');
  await page.click('[data-replay-play]');
  expect(/09:3\d New York/.test(await page.textContent('[data-replay-time]')), await page.textContent('[data-replay-time]'));
  await page.keyboard.press('d');
  const P = '[data-replay-decision]';
  await page.waitForSelector(P);
  await page.click(`${P} [data-option="Long"]`);
  for (const el of await page.locator(`${P} [data-option="2"]`).all()) await el.click();
  await page.click(`${P} [data-option="one"]`); await page.click('[data-replay-target="PDH/PDL"]'); await page.click(`${P} [data-option="A"]`);
  await page.click('[data-replay-take]');
  await page.click('[data-replay-placing] [data-option="market_close"]');
  const box = await page.locator('[data-replay-chart]').boundingBox();
  const at = (x, y) => [box.x + box.width * x, box.y + box.height * y];
  await page.mouse.move(...at(0.6, 0.5)); await page.mouse.down(); await page.mouse.move(...at(0.66, 0.5), { steps: 4 }); await page.mouse.up();
  expect(/stop/.test(await page.textContent('[data-replay-ask]')), 'dragging the chart is not a pick');
  for (const [ys, yt] of [[0.93, 0.06], [0.95, 0.04], [0.97, 0.02]]) {
    await page.mouse.click(...at(0.6, ys)); await page.mouse.click(...at(0.6, yt));
    if (await page.$eval('[data-replay-confirm]', (x) => !x.disabled)) break;
    await page.locator('[data-replay-placing] button', { hasText: 'Clear' }).click();
  }
  await page.click('[data-replay-confirm]');
  await page.waitForSelector('[data-replay-close]');
  await page.click('[data-replay-step]');
  await page.waitForTimeout(400);
  const when = await page.textContent('[data-replay-time]');
  await page.reload();
  await page.click('[data-replay-resume]');
  await page.waitForSelector('[data-replay-close]');
  expect(await page.textContent('[data-replay-time]') === when, `the same minute: ${when}`);
  await page.click('[data-replay-close]');
  await page.waitForFunction(() => /by hand/.test(document.querySelector('[data-replay-msg]')?.textContent ?? ''));
  await page.click('[data-replay-end]'); await page.click('[data-replay-end-yes]');
  const id = (await page.getAttribute('[data-replay-step2]', 'href')).split('=')[1];
  const t = await page.evaluate((x) => fetch('/api/trades/' + x).then((r) => r.json()), id);
  expect(t.r_multiple != null && t.exit_price != null, 'the trade kept through the reload has its result');

  // Left without closing the day: the list says so, and starting asks it first, before any plan is tapped.
  await page.click('[data-replay-home-back]');
  expect(/plan to close/.test(await page.locator('[data-replay-past-session]').first().innerText()), 'what it still owes');
  await page.click('[data-replay-start]');
  await page.click('[data-close-day] [data-day-outcomes] [data-option="C"]');
  await page.click('[data-next-day]');
  await page.waitForSelector('[data-replay-builder="blind"]');
  // A day you don't want can be left without planning it.
  await page.keyboard.press('c');
  await page.click('[data-replay-end]'); await page.click('[data-replay-end-yes]');
  await page.waitForSelector('[data-replay-ended]');
  expect(await page.locator('[data-replay-new]').isEnabled(), 'nothing to close: straight on');
  expect(await page.evaluate((x) => fetch(`/api/trades/${x}?purge=1`, { method: 'DELETE' }).then((r) => r.ok), id), 'cleaned up');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Trade page: below everything already there, MFE and MAE on the bars, exact when replayed and approximate on request', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'journal.db'));
  const replayed = db.prepare("SELECT id FROM trades WHERE bar_measure = 'replay' LIMIT 1").get();
  expect(replayed, 'the Replay check left a replayed trade');
  const id = globalThis.crypto.randomUUID();
  db.prepare(`INSERT INTO trades (id, date, instrument, direction, session, reason, setup_type, htf_bias, premium_discount, target_type, outcome, explanation,
    entry_price, stop_loss, take_profit, exit_price, entry_time, exit_time, r_multiple, mfe_r)
    VALUES (?, '2025-10-21T08:00', 'NQ', 'Long', 'NY AM', 'Rules-based (A+ setup)', 'iFVG', 'With bias', 'Discount', 'Other', 'Win', '',
    25100, 25080, 25140, 25120, '08:00:00', '08:40:00', 1, 0.9)`).run(id);
  db.close();
  const { page, errors } = await open({ width: 1400, height: 950 });
  await page.goto(`${BASE}/trade/${replayed.id}`);
  await page.waitForSelector('[data-trade-bars="replay"]');
  const pageBottom = await page.$eval('[data-trade-page]', (e) => e.getBoundingClientRect().bottom);
  const ours = await page.$eval('[data-trade-bars]', (e) => e.getBoundingClientRect().top);
  expect(ours >= pageBottom - 90, `after the page's own content: ${ours} vs ${pageBottom}`);
  expect(/Exact/.test(await page.textContent('[data-trade-bars-measure]')), 'a replayed trade is exact');
  await page.click('[data-trade-bars-toggle]');
  await page.waitForSelector('[data-bars-chart][data-draw-ms]', { timeout: 10000 });
  await page.goto(`${BASE}/trade/${id}`);
  await page.waitForSelector('[data-trade-bars="none"]');
  await page.click('[data-trade-bars-run]');
  await page.waitForSelector('[data-trade-bars="approx"]');
  expect(/Approximate · CFD moved/.test(await page.textContent('[data-trade-bars-measure]')), 'labelled approximate, on the CFD');
  const after = new DatabaseSync(path.join(dir, 'journal.db'));
  const row = after.prepare('SELECT mfe_r, bar_measure, bar_mfe_r FROM trades WHERE id = ?').get(id);
  after.close();
  expect(row.mfe_r === 0.9 && row.bar_measure === 'approx' && typeof row.bar_mfe_r === 'number', `own MFE kept, new one stored: ${JSON.stringify(row)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Cold Read: a replay trade frozen at its decision, no date, a two-minute clock; graded, taken, then what happened beside the logged grade, every stat with its n', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'journal.db'));
  const rp = db.prepare('SELECT t.id FROM trades t JOIN bar_sessions s ON s.id = t.bar_session_id WHERE s.ended_at IS NOT NULL AND t.deleted_at IS NULL LIMIT 1').get();
  expect(rp, 'the Replay check left an ended session with a trade');
  // Setup only: screenshot items from earlier checks are marked as just read, so this one deals the replay trade.
  const shots = db.prepare('SELECT id FROM trades WHERE deleted_at IS NULL AND bar_session_id IS NULL AND screenshot_path IS NOT NULL AND entry_line_x IS NOT NULL').all();
  for (const s of shots) db.prepare('INSERT INTO cold_reads (id, trade_id, kind, shown_at, choice) VALUES (?, ?, ?, ?, ?)').run(globalThis.crypto.randomUUID(), s.id, 'screenshot', new Date().toISOString(), 'pass');
  db.close();
  const { page, errors } = await open({ width: 1500, height: 950 });
  await page.goto(`${BASE}/study`);
  await page.click('[data-study-tab="cold"]');
  await page.waitForSelector('[data-cold-home]');
  expect(/^1 from the Replay/.test((await page.textContent('[data-cold-pool]')).trim()), `the pool counts the replay trade: ${await page.textContent('[data-cold-pool]')}`);
  await page.click('[data-cold-start]');
  await page.waitForSelector('[data-cold-item="replay"][data-cold-state="reading"]');
  await page.waitForSelector('[data-replay-chart]');
  const body = await page.locator('[data-cold-item]').innerText();
  expect(!/20\d\d|\b(January|February|March|April|June|July|August|September|October|November|December)\b/.test(body), `no date before the answer: ${body.slice(0, 200)}`);
  const c0 = Number(await page.getAttribute('[data-cold-clock]', 'data-cold-clock'));
  expect(c0 <= 120 && c0 >= 90, `the clock starts at two minutes: ${c0}`);
  // Take without the rows is refused, never saved.
  await page.click('[data-cold-take]');
  await page.waitForSelector('[data-cold-msg]');
  for (const r of ['row_sweep', 'row_inversion', 'row_path', 'row_target']) await page.click(`[data-cold-row="${r}"] [data-option="2"]`);
  expect(/A\+/.test(await page.textContent('[data-cold-letter]')), 'four 2s read A+');
  await page.locator('[data-cold-target]').first().click();
  await page.click('[data-cold-take]');
  await page.waitForSelector('[data-cold-reveal]');
  expect(/\w+ \d+, 2025/.test(await page.textContent('[data-cold-when]')), `the date only now: ${await page.textContent('[data-cold-when]')}`);
  expect(await page.locator('[data-cold-compare] tbody tr').count() >= 4, 'the four rows, cold beside logged');
  expect(await page.textContent('[data-cold-letter-cold]') === 'A+' && await page.textContent('[data-cold-letter-logged]') === 'A+', 'both letters from the rows');
  expect(/Take/.test(await page.textContent('[data-cold-call]')), 'my call is shown');
  expect(/^Taken · [+−-]?\d/.test(await page.textContent('[data-cold-happened]')), `the replayed result, from the bars: ${await page.textContent('[data-cold-happened]')}`);
  await page.click('[data-cold-done]');
  await page.waitForSelector('[data-cold-stats][data-cold-n="1"]');
  for (const k of ['time', 'agree', 'skipped', 'losers']) expect(/n \d+$/.test((await page.textContent(`[data-cold-stat="${k}"]`)).trim()), `${k} shows its n`);
  expect(await page.isDisabled('[data-cold-start]'), 'nothing left to read: the trade waits 30 days');
  const after = new DatabaseSync(path.join(dir, 'journal.db'));
  const read = after.prepare("SELECT * FROM cold_reads WHERE trade_id = ? AND kind = 'replay'").get(rp.id);
  after.close();
  expect(read && read.choice === 'take' && read.row_sweep === 2 && read.target && read.seconds > 0 && read.seconds < 40, `stored: ${JSON.stringify({ ...read })}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Trade page: the position tool read off a Demo snapshot — chips, nothing saved until tapped, each tap in the trade history', async () => {
  const { makePositionSnapshot } = await import('./fixtures/makePositionSnapshot.mjs');
  fs.mkdirSync(path.join(dir, 'screenshots'), { recursive: true });
  await makePositionSnapshot(path.join(dir, 'screenshots', 'e2e-tool.png'));
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'journal.db'));
  const id = globalThis.crypto.randomUUID();
  db.prepare(`INSERT INTO trades (id, date, instrument, direction, session, reason, setup_type, htf_bias, premium_discount, target_type, outcome, explanation, account, screenshot_path, entry_price)
    VALUES (?, '2026-12-16T09:30', 'NQ', 'Long', 'NY AM', 'Rules-based (A+ setup)', 'iFVG', 'With bias', 'Discount', 'Other', 'Win', '', 'Demo', 'e2e-tool.png', 25952.4)`).run(id);
  const backtest = db.prepare("SELECT id FROM trades WHERE account = 'Backtest (FX Replay)' AND screenshot_path <> '' LIMIT 1").get();
  db.close();
  const { page, errors } = await open({ width: 1400, height: 950 });
  await page.goto(`${BASE}/trade/${id}`);
  await page.waitForSelector('[data-tool-read]');
  await page.click('[data-tool-read-run]');
  await page.waitForSelector('[data-tool-read-result]', { timeout: 60000 });
  const chip = (f) => page.locator(`[data-tool-chip="${f}"]`);
  expect(await chip('entry_price').getAttribute('data-state') === 'same', 'the entry already on the trade is marked as such');
  expect(await chip('stop_loss').getAttribute('data-state') === 'empty' && /25,882\.8/.test(await chip('stop_loss').innerText()), `the stop: ${await chip('stop_loss').innerText()}`);
  expect(/26,091\.7/.test(await chip('take_profit').innerText()), 'the target');
  expect(await chip('pnl_dollars').count() === 1 && await page.locator('[data-tool-pnl-note]').count() === 1, 'a closed P&L is offered, its caveat on the chip');
  const usable = await page.locator('[data-tool-chip][data-state="empty"]:not([data-tool-chip="pnl_dollars"]), [data-tool-chip][data-state="differs"]:not([data-tool-chip="pnl_dollars"])').count();
  expect((await page.textContent('[data-tool-use-all]')).includes(`Use all ${usable}`), `Use all takes the prices and size, never the P&L: ${usable}`);
  expect(/Long · 2\.00R planned · matches the tool’s own ratio/.test(await page.textContent('[data-tool-read-summary]')), await page.textContent('[data-tool-read-summary]'));
  const read = () => { const d = new DatabaseSync(path.join(dir, 'journal.db')); const r = { ...d.prepare('SELECT stop_loss, take_profit, contracts FROM trades WHERE id = ?').get(id) }; d.close(); return r; };
  expect(read().stop_loss == null && read().take_profit == null, 'reading saved nothing');
  await chip('stop_loss').click();
  await page.waitForSelector('[data-tool-chip="stop_loss"][data-state="applied"]');
  expect(read().stop_loss === 25882.8 && read().take_profit == null, `only the tapped chip: ${JSON.stringify(read())}`);
  const hist = new DatabaseSync(path.join(dir, 'journal.db'));
  const edit = hist.prepare("SELECT new_value FROM trade_edits WHERE trade_id = ? AND field = 'stop_loss'").get(id);
  hist.close();
  expect(/read from the snapshot/.test(edit?.new_value ?? ''), 'in the history');
  if (backtest) {
    await page.goto(`${BASE}/trade/${backtest.id}`);
    await page.waitForSelector('[data-trade-page]');
    await page.waitForTimeout(800);
    expect(await page.locator('[data-tool-read]').count() === 0, 'not on a backtest');
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Replay data: a CSV from Dukascopy\'s Historical Data Export split into day files, a wrong export refused with its reason', async () => {
  const pad = (n) => String(n).padStart(2, '0');
  const rows = ['Gmt time,Open,High,Low,Close,Volume'];
  let p = 20000;
  // Two days of 2019, far from the other checks' bars: Thursday 7 and Friday 8 March, then the Saturday's padding.
  for (let t = Date.parse('2019-03-07T00:00:00Z'), i = 0; t < Date.parse('2019-03-10T00:00:00Z'); t += 60000, i++) {
    const d = new Date(t), at = `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00.000`;
    if (d.getUTCDay() === 6) { rows.push(`${at},${p},${p},${p},${p},0`); continue; }
    const c = +(p + (i % 7) - 3).toFixed(2);
    rows.push(`${at},${p},${Math.max(p, c) + 2},${Math.min(p, c) - 2},${c},0.01`);
    p = c;
  }
  const { page, errors } = await open({ width: 1400, height: 950 }, { nav: 'side' });
  await page.locator('[aria-label="Settings"]').first().click();
  await page.fill('[data-settings-search]', 'dukascopy');
  await page.click('[data-settings-cat="replay"]');
  await page.waitForSelector('[data-replay-csv]');
  expect(await page.locator('[data-replay-howto]').count() === 1, 'the how-to is there');
  const before = await page.evaluate(() => fetch('/api/market-bars').then((r) => r.json()));
  await page.setInputFiles('[data-replay-csv-input]', { name: 'USATECHIDXUSD_Candlestick_1_M_BID_07.03.2019-09.03.2019.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\r\n')) });
  await page.waitForFunction(() => /2 days added/.test(document.querySelector('[data-replay-msg]')?.textContent ?? ''));
  const after = await page.evaluate(() => fetch('/api/market-bars').then((r) => r.json()));
  expect(after.files === before.files + 2 && after.years.some((y) => y.year === '2019' && y.files === 2), `two 2019 day files: ${JSON.stringify(after.years)}`);
  const day = path.join(dir, 'bars', 'usatechidxusd', 'm1', '2019', '2019-03-08.csv');
  const lines = fs.readFileSync(day, 'utf8').trim().split('\n');
  expect(lines[0] === 't,o,h,l,c' && lines.length === 1441 && lines[1].startsWith(`${Date.parse('2019-03-08T00:00:00Z')},`), `the day file: ${lines.length} lines, ${lines[1]}`);
  await page.setInputFiles('[data-replay-csv-input]', { name: 'USATECHIDXUSD_Candlestick_1_M_BID_07.03.2019-09.03.2019.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\r\n')) });
  await page.waitForFunction(() => /2 already here/.test(document.querySelector('[data-replay-msg]')?.textContent ?? ''));
  await page.setInputFiles('[data-replay-csv-input]', { name: 'EURUSD_Candlestick_1_M_BID_07.03.2019-09.03.2019.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\r\n')) });
  await page.waitForFunction(() => /not US Tech 100/.test(document.querySelector('[data-replay-msg]')?.textContent ?? ''));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Replay data: the three steps, their newer export read, a missing day named, a candle to compare', async () => {
  const { page, errors } = await open({ width: 1400, height: 950 }, { nav: 'side' });
  await page.locator('[aria-label="Settings"]').first().click();
  await page.fill('[data-settings-search]', 'csv download');
  await page.click('[data-settings-cat="replay"]');
  await page.waitForSelector('[data-replay-step="3"]');
  expect(await page.locator('[data-replay-step]').count() === 3, 'three steps');
  const panel = (await page.locator('[data-replay-howto]').innerText());
  expect(!/powershell|npm run/i.test(panel), 'no script in the steps');
  expect(/^https:\/\/freeserv\.dukascopy\.com\//.test(await page.getAttribute('[data-replay-page]', 'href')), 'the download page');
  // 2018, away from the other checks: Tuesday 6, Wednesday 7 and Friday 9 March; Thursday is missing.
  const file = (day) => {
    const rows = ['UTC,Open,High,Low,Close,Volume'];
    for (let i = 0; i < 1335; i++) {
      const at = new Date(Date.parse(`${day}T00:00:00Z`) + i * 60000).toISOString().slice(0, 19), o = 7000 + (i % 11);
      rows.push(`${at}+00:00,${o},${o + 2},${o - 2},${o + 1},0.02`);
    }
    return { name: `USATECH.IDX-USD_1Minute_BID_${day}_00_00-23_59_UTC.csv`, mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')) };
  };
  await page.setInputFiles('[data-replay-csv-input]', ['2018-03-06', '2018-03-07', '2018-03-09'].map(file));
  await page.waitForFunction(() => /3 days added/.test(document.querySelector('[data-replay-msg]')?.textContent ?? ''));
  const c = await page.evaluate(() => fetch('/api/market-bars?check=1').then((r) => r.json()));
  expect(c.missing.some((m) => m.from === '2018-03-08' && m.to === '2018-03-08'), `Thursday missing: ${JSON.stringify(c.missing.slice(0, 3))}`);
  await page.waitForSelector('[data-replay-check="gaps"] [data-replay-missing]');
  expect(/8 Mar 2018|Mar 8, 2018/.test(await page.textContent('[data-replay-missing]')), await page.textContent('[data-replay-missing]'));
  await page.waitForSelector('[data-replay-look]');
  // 7 March at 09:30 New York is 14:30 UTC, minute 870: five candles from 7001.
  const d = await page.evaluate(() => fetch('/api/market-bars?day=2018-03-07&tf=5m').then((r) => r.json()));
  expect(d.open && d.open.t === Date.parse('2018-03-07T14:30:00Z') && d.open.o === 7000 + (870 % 11) && d.open.c === 7000 + (874 % 11) + 1, `the 09:30 candle: ${JSON.stringify(d.open)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Liquid glass: a window that opened as a drop lands with its lens built for its own corner, not the drop\'s', async () => {
  const { page, errors } = await open({ width: 1460, height: 990 }, { nav: 'side' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(1200);
  await page.locator('[aria-label="Settings"]').first().click();
  await page.waitForTimeout(1800);
  const r = await page.evaluate(async () => {
    const el = document.querySelector('[data-settings-window][data-lg-on]') ?? [...document.querySelectorAll('[data-lg-on]')].sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
    if (!el) return null;
    const id = el.style.getPropertyValue('--lg-lens').match(/#(lg-\d+)/)?.[1];
    const href = id && document.getElementById(id)?.querySelector('feImage')?.getAttribute('href');
    if (!href) return null;
    const img = new Image(); img.src = href; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const m = Math.ceil(38 * img.width / el.offsetWidth); // its bezel
    let bent = 0;
    for (let y = m; y < c.height - m; y++) for (let x = m; x < c.width - m; x++) { const k = (y * c.width + x) * 4; if (Math.abs(d[k] - 128) > 2 || Math.abs(d[k + 1] - 128) > 2) bent++; }
    return { bent, flying: el.dataset.glassDrop ?? null, held: el.dataset.lgRadius ?? null };
  });
  expect(r != null, 'the Settings window is liquid glass');
  expect(r.bent === 0, `nothing bends inside the window, only at its rim: ${r.bent} map pixels do`);
  expect(r.flying === null && r.held === null, 'landed, the held corner is let go');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('A window opened by a key (M) and closed with Escape leaves the page still: nothing big recoils, only a button would', async () => {
  const { page, errors } = await open({ width: 1460, height: 990 });
  await page.goto(`${BASE}/analytics`);
  await page.waitForTimeout(1500);
  await page.evaluate(() => { document.activeElement?.blur?.(); window.__big = []; const orig = Element.prototype.animate; Element.prototype.animate = function (...a) { const r = this.getBoundingClientRect(); if (r.width > 480 && r.height > 240 && !this.closest('[role="dialog"],[data-glass-drop],[data-sheet]')) window.__big.push(this.tagName); return orig.apply(this, a); }; });
  await page.keyboard.press('m');
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1200);
  const big = await page.evaluate(() => window.__big);
  expect(!big.includes('BODY') && !big.includes('HTML') && !big.includes('MAIN'), `the page itself did not bounce: ${big.join(', ')}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('New trade pressed again while it is still closing opens again: never a missing tab, never a window that cannot open', async () => {
  const { page, errors } = await open({ width: 1460, height: 990 });
  await page.goto(`${BASE}/analytics`);
  await page.waitForTimeout(1500);
  const btn = page.locator('[data-new-trade]:visible').first();
  for (const gap of [40, 150, 300]) {
    await btn.click();
    await page.waitForSelector('[data-sheet]');
    await page.waitForTimeout(600);
    await page.locator('[data-close]').first().click();
    if (await page.locator('[data-close-dialog]').count()) await page.locator('[data-close-action]').last().click();
    await page.waitForTimeout(gap);
    await btn.click();
    await page.waitForTimeout(1500);
    const s = await page.evaluate(() => { const r = document.querySelector('[data-capture-root]'); const sh = document.querySelector('[data-sheet]'); return { path: location.pathname, live: !!r && r.style.pointerEvents !== 'none', shown: !!sh && getComputedStyle(sh).visibility !== 'hidden' }; });
    expect(s.path === '/new' && s.live && s.shown, `pressed again ${gap} ms into the close, New trade is open and usable: ${JSON.stringify(s)}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
    if (await page.locator('[data-close-dialog]').count()) { await page.locator('[data-close-action]').last().click(); await page.waitForTimeout(1200); }
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('New trade closed twice within four seconds still answers the next press: an old close never ends a newer one', async () => {
  const { page, errors } = await open({ width: 1460, height: 990 });
  await page.goto(`${BASE}/analytics`);
  await page.waitForTimeout(1500);
  const btn = page.locator('[data-new-trade]:visible').first();
  const close = async () => {
    await page.locator('[data-close]').first().click();
    if (await page.locator('[data-close-dialog]').count()) await page.locator('[data-close-action]').last().click();
  };
  await btn.click(); await page.waitForSelector('[data-sheet]'); await page.waitForTimeout(700);
  const t0 = Date.now();
  await close();
  await page.waitForTimeout(1300);
  await btn.click(); await page.waitForSelector('[data-sheet]');
  // The second close is in flight as the first one's four-second limit passes, and the press comes just after.
  await page.waitForTimeout(Math.max(0, 3900 - (Date.now() - t0)));
  await close();
  await page.waitForTimeout(Math.max(0, 4120 - (Date.now() - t0)));
  await btn.click();
  await page.waitForTimeout(1800);
  const s = await page.evaluate(() => { const r = document.querySelector('[data-capture-root]'); return { path: location.pathname, live: !!r && r.style.pointerEvents !== 'none', sheet: !!document.querySelector('[data-sheet]') }; });
  expect(s.path === '/new' && s.live && s.sheet, `New trade is open: ${JSON.stringify(s)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

/* ───────── Rubrics of your own (060) and Strategies (061). Last, and they put back what they change: a second
   rubric adds a switch to New trade, and every check above reads New trade as it is without one. ───────── */
const VWAP = { steps: [
  { id: 'side', kind: 'gate', label: 'Side of VWAP', help: '', pass: 'Right side', fail: 'Wrong side' },
  { id: 'trend', kind: 'score', label: 'Trend', help: '', defs: ['None', 'Weak', 'Clear'], weight: 1, zeroKills: true },
  { id: 'react', kind: 'score', label: 'Reaction', help: '', defs: ['None', 'Slow', 'Sharp'], weight: 1, zeroKills: false },
], bands: { 'A+': 100, A: 75, B: 60 }, minR: 2 };

await check('Settings → Rubric: a starter opens the editor, Escape keeps Settings, a saved rubric is offered', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('signature:settings-toggle', { detail: { cat: 'rubric' } })));
  await page.waitForSelector('[data-settings=rubric]');
  await page.click('[data-starter=vwap]');
  await page.waitForSelector('[data-rubric-editor]');
  await page.waitForTimeout(700);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-rubric-editor]', { state: 'detached' });
  expect(await page.locator('[data-settings=rubric]').count() === 1, 'Settings is still open');
  await page.click('[data-starter=vwap]');
  await page.waitForSelector('[data-rubric-editor]');
  await page.waitForTimeout(700);
  await page.fill('[data-rubric-name]', 'E2E starter');
  await page.click('[data-rubric-save]');
  await page.waitForFunction(() => /E2E starter/.test(document.querySelector('[data-settings=rubric]')?.textContent ?? ''));
  await page.evaluate(async () => { const r = (await (await fetch('/api/rubrics')).json()).rubrics.find((x) => x.name === 'E2E starter'); await fetch(`/api/rubrics/${r.id}`, { method: 'DELETE' }); });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Strategies: a page from a starter saves as you type, takes charts, and its rubric brings trades to it; a backup brings all of it back', async () => {
  const { page, errors } = await open({ width: 1920, height: 1080 }, { nav: 'side' });
  await page.waitForTimeout(500);
  await page.keyboard.press('9');
  await page.waitForURL('**/strategy');
  await page.click('[data-strategy-starter=vwap]');
  await page.waitForURL('**/strategy/*');
  const id = page.url().match(/strategy\/([^?]+)/)[1];
  await page.fill('[data-strategy-name]', 'E2E VWAP');
  await page.click('[data-add=step]');
  await page.locator('[data-step="4"] input:not([type=file])').first().fill('The last step');
  await page.waitForSelector('[data-save-state=saved]');
  // A chart, by paste: it goes to the part being typed in.
  await page.locator('[data-section=idea] textarea').first().click();
  await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 320, height: 180 }); c.getContext('2d').fillRect(0, 0, 320, 180);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'x.png', { type: 'image/png' }));
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForSelector('[data-shots=idea] [data-shot]');
  const read = () => page.evaluate(async (i) => (await fetch(`/api/strategies/${i}`)).json(), id);
  let s = await read();
  expect(s.strategy.name === 'E2E VWAP' && s.strategy.doc.steps.at(-1).title === 'The last step' && s.shots.length === 1, 'the words and the chart are saved');
  expect(s.strategy.status === 'idea' && s.rubric === null && s.strategy.doc.test.sample === null, 'nothing is chosen for you');
  // Graded on a rubric; New trade opens on it.
  const rubric = await page.evaluate(async ({ definition, i }) => {
    const send = (u, method, body) => fetch(u, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
    const r = await send('/api/rubrics', 'POST', { name: 'E2E rubric', description: '', definition });
    await send('/api/rubrics', 'PUT', { active: r.id }); await send(`/api/strategies/${i}`, 'PATCH', { rubric_id: r.id });
    localStorage.setItem('signature.lastAccount', 'Backtest (FX Replay)');
    return r.id;
  }, { definition: VWAP, i: id });
  await page.goto(`${BASE}/new`);
  await page.waitForSelector('[data-custom-rubric]');
  await windowSettled(page);
  // Loaded on its own, the form may be drawn before it listens.
  await page.waitForFunction(() => { const el = document.querySelector('[data-custom-rubric]'); return el && Object.keys(el).some((k) => k.startsWith('__reactProps')); });
  await page.waitForTimeout(300);
  for (const k of ['1', '2', '2', 'l']) await page.keyboard.press(k);
  await page.locator('button', { hasText: /^2R$/ }).first().click();
  expect(await page.locator('[data-grade]').first().getAttribute('data-grade') === 'A+', 'four of four on your own steps is an A+');
  await page.keyboard.press('t');
  await page.waitForSelector('[data-outcome-step]');
  const t = await page.evaluate(async (r) => (await (await fetch('/api/trades?pending=1')).json()).find((x) => x.rubric_id === r), rubric);
  expect(t && t.rubric_version === 100 && t.grade_letter === 'A+', `the trade keeps your rubric: ${JSON.stringify(t && { v: t.rubric_version, g: t.grade_letter })}`);
  const done = await page.evaluate(async (x) => { const f = new FormData(); f.append('trade', JSON.stringify({ ...x, explanation: 'It came back to VWAP and turned. '.repeat(6), lesson: 'I waited for the close before entering. '.repeat(6), outcome: 'Win', status: 'Settled', r_multiple: 2, outcome_at: new Date().toISOString() })); const r = await fetch(`/api/trades/${x.id}`, { method: 'PUT', body: f }); return { ok: r.ok, body: await r.text() }; }, t);
  expect(done.ok, `the outcome is saved: ${done.body.slice(0, 200)}`);
  s = await read();
  expect(s.trades.some((x) => x.id === t.id && !x.byHand) && s.results.backtest.m.n === 1 && s.results.real.m.n === 0, 'it joined by itself, with the backtests');
  // The trade's own page and the strategy's, as they are read.
  await page.goto(`${BASE}/trade/${t.id}`);
  await page.waitForFunction(() => /E2E rubric/.test(document.body.textContent) && /Reaction/.test(document.body.textContent));
  await page.goto(`${BASE}/strategy/${id}`);
  await page.waitForSelector('[data-world=backtest][data-n="1"]');
  expect(/Too early|1 of/.test(await page.locator('[data-world=backtest] [data-sample-state]').innerText()), 'one trade is called early');
  // Out and back in.
  const back = await page.evaluate(async ({ i, tid }) => {
    const zip = await (await fetch('/api/export')).blob();
    await fetch(`/api/strategies/${i}`, { method: 'DELETE' });
    const gone = (await fetch(`/api/strategies/${i}`)).status;
    const r = await fetch('/api/import', { method: 'POST', body: zip });
    const p = await (await fetch(`/api/strategies/${i}`)).json();
    const img = p.shots?.[0] ? (await fetch(`/api/screenshots/${p.shots[0].path}`)).status : 0;
    return { gone, ok: r.ok, name: p.strategy?.name, img, trade: p.trades?.some((x) => x.id === tid) };
  }, { i: id, tid: t.id });
  expect(back.gone === 404 && back.ok && back.name === 'E2E VWAP' && back.img === 200 && back.trade, `the backup brings it back: ${JSON.stringify(back)}`);
  // Put back as it was.
  await page.evaluate(async ({ i, tid, r }) => {
    await fetch('/api/rubrics', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: null }) });
    await fetch(`/api/strategies/${i}`, { method: 'DELETE' }); await fetch(`/api/trades/${tid}`, { method: 'DELETE' });
    await fetch(`/api/rubrics/${r}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: true }) });
  }, { i: id, tid: t.id, r: rubric });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Scrolling: a box that holds lenses moves as one piece, and its glass keeps bending while it scrolls', async () => {
  const { page, errors } = await open({ width: 1500, height: 620 }, { nav: 'top', glassStyle: 'liquid', glassTier: 'full' });
  await page.waitForTimeout(500);
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-lg-scroller] [data-lg-on]');
  const s = await page.evaluate(async () => {
    const box = [...document.querySelectorAll('[data-lg-scroller]')].find((x) => x.scrollHeight > x.clientHeight + 120 && x.querySelector('[data-lg-on]')); const lens = box.querySelector('[data-lg-on]');
    box.style.scrollBehavior = 'auto'; box.scrollTop = 60;
    const seen = [];
    for (let i = 0; i < 4; i++) { await new Promise((r) => requestAnimationFrame(r)); box.scrollTop += 10; seen.push(getComputedStyle(lens).backdropFilter); }
    return { moved: box.scrollTop > 60, will: getComputedStyle(box).willChange, seen };
  });
  expect(s.moved && s.will === 'scroll-position', `it moves as one: ${s.will}`);
  expect(s.seen.every((f) => /url\(/.test(f)), `it bends on every frame of the scroll: ${s.seen.join(' | ')}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Strategies: customised, given a rubric, tested on it, duplicated and deleted, all from its page and its card', async () => {
  const { page, errors } = await open({ width: 1500, height: 950 }, { nav: 'side' });
  const id = await page.evaluate(async () => (await (await fetch('/api/strategies', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'E2E layout', doc: { what: 'w', steps: [{ id: 'a', title: 'Trend' }] } }) })).json()).id);
  await page.goto(`${BASE}/strategy/${id}?edit=1`);
  await page.waitForSelector('[data-strategy-outline]');
  await page.waitForTimeout(600);
  const doc = () => page.evaluate(async (i) => (await (await fetch(`/api/strategies/${i}`)).json()).strategy.doc, id);
  const keys = () => page.locator('[data-section]').evaluateAll((l) => l.map((x) => x.dataset.section));
  await page.click('[data-customize]');
  await page.waitForSelector('[data-strategy-customize]');
  await page.click('[data-layout-row=where] [data-section-show]');
  await page.click('[data-layout-row=steps] [aria-label*=" up"]');
  await page.fill('[data-layout-row=idea] input', 'Thesis');
  await page.click('[data-add-section]');
  const own = await page.locator('[data-layout-row^="own:"]').getAttribute('data-layout-row');
  await page.fill(`[data-layout-row="${own}"] input`, 'Psychology');
  await page.locator('[data-page-color^="#"]').first().click();
  await page.click('[data-customize-done]');
  await page.waitForSelector('[data-strategy-customize]', { state: 'detached' });
  await page.waitForSelector('[data-save-state=saved]');
  const k = await keys(); const d = await doc();
  expect(!k.includes('where') && k.indexOf('steps') < k.indexOf('indicators') && k.at(-1) === own, `the page follows: ${k.join()}`);
  expect(d.look.names.idea === 'Thesis' && d.own[0].title === 'Psychology' && /^#/.test(d.look.color), `it is saved: ${JSON.stringify(d.look)}`);
  // Its rubric, from an outline that is already whole; then tried, then a backtest opened on it.
  await page.click('[data-rubric-way=blank] [data-blank-rubric]');
  await page.waitForSelector('[data-rubric-editor]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-rubric-editor]', { state: 'detached' });
  await page.locator('[data-rubric-way=outline] button').first().click();
  await page.locator('[role=option]').filter({ hasText: 'VWAP' }).first().click();
  await page.waitForSelector('[data-rubric-editor]');
  await page.locator('[data-rubric-editor] button', { hasText: /^(Save|Create)/ }).first().click();
  await page.waitForSelector('[data-log-backtest]');
  await page.click('[data-try-rubric]');
  await page.waitForSelector('[data-rubric-try] [data-rubric=custom]');
  const rubric = await page.locator('[data-strategy-rubric]').getAttribute('data-strategy-rubric');
  await page.evaluate(() => localStorage.setItem('signature.lastAccount', 'Live'));
  await page.click('[data-log-backtest]');
  await page.waitForSelector(`[data-custom-rubric]`);
  await page.waitForSelector(`[data-rubric-switch="${rubric}"]`);
  expect(/Backtest/.test(await page.locator('[data-custom-rubric]').innerText()), 'on the backtest account');
  await windowSettled(page);
  await page.keyboard.press('Escape');
  await page.waitForURL(`**/strategy/${id}*`);
  // A copy and a delete, from the cards.
  await page.goto(`${BASE}/strategy`);
  const card = (n) => page.locator('[data-card-tools]').filter({ has: page.locator(`[aria-label="Options for ${n}"]`) });
  await page.waitForTimeout(500);
  await card('E2E layout').locator('[data-card-menu]').click();
  await card('E2E layout').locator('[data-card-duplicate]').click();
  await card('E2E layout copy').waitFor();
  for (const n of ['E2E layout copy', 'E2E layout']) {
    await card(n).locator('[data-card-menu]').click();
    await card(n).locator('[data-card-delete]').click();
    await page.locator('[data-confirm] button', { hasText: 'Delete strategy' }).click();
    await card(n).waitFor({ state: 'detached' });
  }
  await page.evaluate((r) => fetch(`/api/rubrics/${r}`, { method: 'DELETE' }), rubric);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Glass rules on every screen: at most six pieces, none on another, calm cards; menus on a calm ground', async () => {
  const { page } = await open({ width: 1440, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  const wrong = [];
  for (const u of ['/', '/analytics', '/analytics?tab=time', '/calendar', '/journal', '/path', '/study', '/prop', '/strategy', '/replay', '/goals', '/consistency', '/playbook', '/review', '/review/week', '/executions', '/trash', '/day']) {
    await page.goto(`${BASE}${u}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-strip-glass][data-lg-on]', { timeout: 10000 });
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 4 && b.height > 4 && b.bottom > 0 && b.top < innerHeight; };
      const on = [...document.querySelectorAll('[data-lg-on]')].filter(seen);
      return { n: on.length, nested: on.filter((e) => e.parentElement.closest('[data-lg-on]')).length,
        frosted: [...document.querySelectorAll('.glass:not([data-lg-on], .lg-card, .absolute, .fixed)')].filter((e) => seen(e) && getComputedStyle(e).backdropFilter !== 'none').length };
    });
    if (r.n > 6 || r.nested || r.frosted) wrong.push(`${u} ${JSON.stringify(r)}`);
  }
  expect(!wrong.length, wrong.join(' | '));
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.locator('[role="combobox"]:visible').first().click();
  await page.waitForSelector('[role="listbox"][data-lg-on]:not([data-glass-drop])', { timeout: 15000 });
  // How solid: the sheet's own fill and the calm ground on it, together.
  const g = await page.evaluate(() => (() => { const c = document.createElement('canvas').getContext('2d'); const a = (v) => { c.clearRect(0, 0, 1, 1); c.fillStyle = v; c.fillRect(0, 0, 1, 1); return c.getImageData(0, 0, 1, 1).data[3] / 255; }; const e = document.querySelector('[role="listbox"][data-lg-on]'); return 1 - (1 - a(getComputedStyle(e).backgroundColor)) * (1 - a(getComputedStyle(e, '::after').backgroundColor)); })());
  expect(g >= 0.84, `a menu's ground: ${g}`);
  // New goal opens over Goals: Escape closes one window at a time.
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => window.dispatchEvent(new Event('signature:goals-open')));
  await page.locator('[data-goals-sheet] [data-goal-add]').click();
  await page.waitForSelector('[data-goal-dialog]');
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-goal-dialog]', { state: 'detached', timeout: 10000 });
  expect(await page.locator('[data-goals-sheet]').count() === 1, 'Escape closed Goals along with New goal');
  await page.context().close();
});

await check('A page rebuilt because its language differs keeps the theme; Goals has its New goal button with the side rail; Home tiles never overlap their figure', async () => {
  const other = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'es-CR', timezoneId: 'Asia/Tokyo' });
  await other.addInitScript(() => { localStorage.setItem('signature:theme', 'nightfall'); localStorage.setItem('signature:welcome-day', new Date().toLocaleDateString('en-CA')); });
  const lost = [];
  for (const u of ['/path', '/consistency', '/day', '/calendar', '/review']) {
    const p = await other.newPage();
    await p.goto(`${BASE}${u}`, { waitUntil: 'networkidle' });
    const got = await p.evaluate(() => `${document.documentElement.dataset.theme} ${document.documentElement.dataset.mode}`);
    if (got !== 'nightfall dark') lost.push(`${u}: ${got}`);
    await p.close();
  }
  await other.close();
  expect(!lost.length, lost.join(' | '));
  for (const nav of ['side', 'top']) {
    const { page } = await open({ width: 1440, height: 900 }, { nav, glassStyle: 'liquid' });
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    await page.evaluate(() => window.dispatchEvent(new Event('signature:goals-open')));
    await page.locator('[data-goals-sheet] [data-goal-add]').click();
    await page.waitForSelector('[data-goal-dialog]');
    await page.context().close();
  }
  for (const width of [1440, 1100, 900, 760, 640]) {
    const { page } = await open({ width, height: 900 }, { nav: 'top', glassStyle: 'liquid', dashWorld: 'all' });
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    const bad = await page.evaluate(() => [...document.querySelectorAll('[data-dash-tile="ratio"], [data-dash-tile="winrate"], [data-dash-tile="pf"]')].flatMap((t) => {
      const v = t.querySelector('.tabular-nums.leading-none'), b = v.parentElement.nextElementSibling?.getBoundingClientRect(), c = t.getBoundingClientRect();
      if (!b) return [];
      const range = document.createRange(); range.selectNodeContents(v); const w = range.getBoundingClientRect();
      return (w.right > b.left + 0.5 && w.left < b.right && w.bottom > b.top + 0.5 && w.top < b.bottom) || b.right > c.right || b.bottom > c.bottom ? [t.dataset.dashTile] : [];
    }));
    expect(!bad.length, `Home tiles at ${width}: ${bad.join(', ')}`);
    await page.context().close();
  }
});

await check('Analytics on demand: a costly widget behind a stack is worked out when you reach for it, says so if it fails, and loads on the next turn', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top' });
  const asked = [];
  page.on('request', (r) => { const w = new URL(r.url()).searchParams.get('widget'); if (/stats-board/.test(r.url()) && w) asked.push(w); });
  await page.mouse.move(2, 400);
  await page.goto(`${BASE}/analytics?src=all`, { waitUntil: 'networkidle' });
  const tile = page.locator('[data-tile="st-equity"]');
  await tile.waitFor();
  expect(asked.length === 0, `nothing asked for before you reach: ${asked}`);
  let fail = true;
  await page.route('**/api/stats-board?**widget=**', (r) => (fail ? r.abort() : r.continue()));
  await tile.hover();
  const dot = (n) => tile.locator('[data-stack-rail] button').nth(n);
  const last = await tile.locator('[data-stack-rail] button').evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-label') === 'Eval odds'));
  expect(last > 0, 'Eval odds waits behind the equity curve');
  await dot(last).click();
  await tile.locator('text=This did not load.').waitFor();
  fail = false;
  await dot(0).click(); await page.waitForTimeout(400); await dot(last).click();
  await page.waitForFunction(() => { const f = document.querySelector('[data-tile="st-equity"] [data-front][data-widget="eval-odds"]'); return f && !/did not load|Working it out/.test(f.innerText) && f.innerText.trim().length > 10; }, null, { timeout: 15000 });
  const n = asked.length;
  await dot(0).click(); await page.waitForTimeout(400); await dot(last).click(); await page.waitForTimeout(400);
  expect(asked.length === n, 'worked out once');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Journal by month: months load when opened, the list never carries text, and nothing written is lost', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top' });
  const api = (u, method = 'GET', body) => page.evaluate(async ([u, method, body]) => { const r = await fetch(u, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: r.status, json: await r.json() }; }, [u, method, body]);
  await page.goto(`${BASE}/trash`);
  const ids = {};
  for (const [k, day, text] of [['new', '2031-03-09', 'newest words'], ['old', '2019-02-11', 'old words Ébano'], ['old2', '2019-02-03', 'older words'], ['long', '2019-01-05', 'long '.repeat(20000)]])
    ids[k] = (await api('/api/journal', 'POST', { day, title: `JBM ${k}`, body: `<p>${text}</p>`, pinned: false })).json.id;
  const body = async (k) => (await api(`/api/journal/${ids[k]}`)).json.body;
  // The server refuses a save without its text, and keeps the page.
  expect((await api(`/api/journal/${ids.old}`, 'PUT', { day: '2019-02-11', title: 'x', pinned: false })).status === 400, 'a save without text is refused');
  expect(/old words/.test(await body('old')), 'and the page is untouched');
  const rows = (await api('/api/journal?month=2019-02')).json;
  expect(rows.length === 2 && rows.every((r) => !('body' in r)), `rows without text: ${JSON.stringify(rows).slice(0, 200)}`);

  const asked = [];
  page.on('request', (r) => { if (/\/api\/journal\?month/.test(r.url())) asked.push(r.url()); });
  await page.goto(`${BASE}/journal`, { waitUntil: 'networkidle' });
  expect(!(await page.content()).includes('older words'), 'an unopened month is not in the page');
  const editor = page.locator('.signature-page');
  await page.locator('[data-journal-month="2019-02"] > button').click();
  await page.waitForSelector(`[data-journal-row="${ids.old}"]`);
  expect(asked.length === 1, `one month asked for: ${asked.length}`);

  // A page whose text does not arrive never opens, and nothing is saved over it.
  const puts = []; page.on('request', (r) => { if (r.method() === 'PUT') puts.push(r.url()); });
  await page.route(`**/api/journal/${ids.old}`, (r) => (r.request().method() === 'GET' ? r.abort() : r.continue()));
  const before = await editor.innerText();
  await page.locator(`[data-journal-row="${ids.old}"]`).click();
  await page.waitForSelector('[data-journal-trouble]');
  await page.waitForTimeout(1200);
  expect(await editor.innerText() === before && !puts.some((u) => u.includes(ids.old)), 'the open page stays, nothing saved');
  await page.unroute(`**/api/journal/${ids.old}`);

  // Opened, edited; the save fails, says so, and lands once it can.
  await page.locator(`[data-journal-row="${ids.old}"]`).click();
  await page.waitForFunction(() => document.querySelector('.signature-page')?.innerText.includes('old words'));
  let fail = true;
  await page.route(`**/api/journal/${ids.old}`, (r) => (fail && r.request().method() === 'PUT' ? r.fulfill({ status: 500, body: '{}' }) : r.continue()));
  await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.type(' and more');
  await page.waitForSelector('[data-journal-save="failed"]', { timeout: 5000 });
  // Another page opened and edited meanwhile; then away to another tab.
  await page.locator(`[data-journal-row="${ids.old2}"]`).click();
  await page.waitForFunction(() => document.querySelector('.signature-page')?.innerText.includes('older words'));
  await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.type(' too');
  await page.locator('nav[data-tabs] a[href="/calendar"]').first().click();
  await page.waitForURL(/calendar/);
  fail = false;
  await page.waitForTimeout(5500);
  expect(/old words Ébano and more/.test(await body('old')), `the failed save landed after leaving: ${await body('old')}`);
  expect(/older words too/.test(await body('old2')), 'the other page too');

  // Over 64 KB, still saved on the way out.
  await page.goto(`${BASE}/journal?page=${ids.long}`, { waitUntil: 'networkidle' });
  await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.type('THE END');
  await page.locator('nav[data-tabs] a[href="/calendar"]').first().click();
  await page.waitForTimeout(1500);
  expect(/THE END/.test(await body('long')), 'a long page saved on leaving');

  // Search reaches months that were never opened, accents and case included.
  await page.goto(`${BASE}/journal`, { waitUntil: 'networkidle' });
  await page.fill('input[placeholder="Search your pages…"]', 'éBANO');
  await page.waitForSelector(`[data-journal-found] [data-journal-row="${ids.old}"]`);
  await page.locator(`[data-journal-row="${ids.old}"]`).click();
  await page.waitForFunction(() => document.querySelector('article input')?.value === 'JBM old');
  // A new date moves it to its month; clearing a page on purpose still saves.
  await page.fill('article input[type="date"]', '2019-01-20');
  await page.fill('input[placeholder="Search your pages…"]', '');
  await page.waitForSelector(`[data-journal-month="2019-01"] [data-journal-row="${ids.old}"]`);
  expect(await page.locator('[data-journal-month="2019-01"] [data-journal-row]').count() === 2, 'the rest of that month came along');
  await editor.click(); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete');
  await page.waitForTimeout(1500);
  const cleared = (await api(`/api/journal/${ids.old}`)).json;
  expect(cleared.day === '2019-01-20' && !cleared.plain.trim(), `cleared on purpose: ${JSON.stringify(cleared).slice(0, 160)}`);
  for (const id of Object.values(ids)) await api(`/api/journal/${id}`, 'DELETE');
  await page.context().close();
  expect(!errors.filter((e) => !/500|Failed to load|ERR_FAILED/.test(e)).length, errors.join(' | '));
});

await check('Glass rules in windows: words on a calm ground, and no button is glass on glass', async () => {
  for (const theme of ['cream', 'smoke']) {
    const { page } = await open(undefined, { nav: 'top' });
    await page.evaluate((t) => localStorage.setItem('signature:theme', t), theme);
    for (const [name, show] of [['check-in', () => page.evaluate(() => window.dispatchEvent(new CustomEvent('signature:checkin-open', { detail: 'morning' })))], ['Theme studio', () => page.keyboard.press('l')], ['New trade', () => page.locator('[data-new-trade]:visible').first().click()]]) {
      await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' });
      await show();
      const sel = ':is([role="dialog"], [data-capture-root] [data-sheet])[data-lg-on]:not([data-glass-drop])';
      await page.waitForSelector(sel, { timeout: 15000 });
      const r = await page.evaluate((q) => { const w = document.querySelector(q);
        return { alpha: (() => { const c = document.createElement('canvas').getContext('2d'); const a = (v) => { c.clearRect(0, 0, 1, 1); c.fillStyle = v; c.fillRect(0, 0, 1, 1); return c.getImageData(0, 0, 1, 1).data[3] / 255; }; const e = w; return 1 - (1 - a(getComputedStyle(e).backgroundColor)) * (1 - a(getComputedStyle(e, '::after').backgroundColor)); })(), buttons: w.querySelectorAll('button[data-lg-on]').length }; }, sel);
      expect(r.alpha >= 0.84 && r.buttons === 0, `${theme} ${name}: ${r.alpha} ${r.buttons}`);
    }
    await page.context().close();
  }
});

await check('Glass rules on Home: at most six pieces of glass at rest, none on another, calm cards, and quiet rims behind another program', async () => {
  for (const nav of ['top', 'side']) {
    const { page, errors } = await open({ width: 1440, height: 900 }, { nav, glassStyle: 'liquid' });
    await page.goto(`${BASE}/dashboard`);
    await page.waitForFunction(() => document.querySelectorAll('[data-strip-glass][data-lg-on]').length >= 3, null, { timeout: 10000 });
    const r = await page.evaluate(() => {
      const on = [...document.querySelectorAll('[data-lg-on]')].filter((e) => e.offsetWidth);
      return { n: on.length, nested: on.filter((e) => e.parentElement.closest('[data-lg-on]')).length,
        flat: [...document.querySelectorAll('[data-strip] .bar-ctl')].every((e) => e.dataset.lgOn == null),
        // A card is frosted, never bent, and never holds another card.
        cards: document.querySelectorAll('[data-dashboard] .lg-card').length, bent: document.querySelectorAll('.lg-card[data-lg-on]').length, stacked: document.querySelectorAll('.lg-card .lg-card').length };
    });
    expect(r.n <= 6 && r.nested === 0 && r.flat && r.cards > 4 && r.bent === 0 && r.stacked === 0, `${nav}: ${JSON.stringify(r)}`);
    const rim = (test, why) => page.waitForFunction(`(${test})(Number(getComputedStyle(document.querySelector('[data-strip-glass][data-lg-on]'), '::before').opacity))`, null, { timeout: 5000 }).catch(() => expect(false, why));
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await rim('(o) => o < 0.4', 'the rims step back behind another program');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await rim('(o) => o > 0.85', 'and come back');
    await page.context().close();
    expect(!errors.length, errors.join(' | '));
  }
});

await check('The top-left switches take their clicks in the desktop app: only the title bar itself is a drag region', async () => {
  // The property is inherited and regions add up in document order, so the centred tab strip (drag, as wide as the
  // bar, after the switches) handed their clicks to the window. A browser clicks through it; the rule is what is checked.
  const { page, errors } = await open({ width: 1700, height: 950 }, { nav: 'top' });
  for (const u of ['/dashboard', '/calendar', '/replay', '/']) {
    await page.goto(BASE + u); await page.waitForSelector('header.titlebar-drag [data-bar-eye]');
    const r = await page.evaluate(() => {
      const bar = document.querySelector('header.titlebar-drag');
      return { bar: getComputedStyle(bar).webkitAppRegion, inside: [...bar.querySelectorAll('*')].filter((e) => getComputedStyle(e).webkitAppRegion === 'drag').map((e) => e.tagName + '.' + String(e.className).slice(0, 30)),
        buttons: [...bar.querySelectorAll('button, a')].filter((b) => getComputedStyle(b).webkitAppRegion !== 'no-drag').length };
    });
    expect(r.bar === 'drag', `${u}: the bar still moves the window`);
    expect(!r.inside.length, `${u}: drag regions inside the bar: ${r.inside.slice(0, 4).join(' | ')}`);
    expect(!r.buttons, `${u}: every button takes its click`);
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Settings: the chosen category sits above its neighbours, so its glass passes over them going up as well as down', async () => {
  const { page, errors } = await open({ width: 1500, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`);
  await page.locator('[aria-label="Settings"]').first().click();
  await page.waitForSelector('[data-settings-window]');
  for (const [from, to] of [['appearance', 'personal'], ['personal', 'appearance']]) {
    await page.click(`[data-settings-cat="${from}"]`); await page.waitForTimeout(700);
    // Half-way there, the pill is what is painted over the labels it crosses.
    const z = await page.evaluate(async (to) => {
      document.querySelector(`[data-settings-cat="${to}"]`).click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const all = [...document.querySelectorAll('[data-settings-cat]')];
      const on = all.find((b) => b.querySelector('[data-lg-sel]'));
      return { on: on?.dataset.settingsCat, z: Number(getComputedStyle(on).zIndex), rest: all.filter((b) => b !== on && getComputedStyle(b).zIndex !== 'auto').length };
    }, to);
    expect(z.on === to && z.z === 1 && z.rest === 0, `${from} to ${to}: ${JSON.stringify(z)}`);
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Which trades: the chosen world is a glass pill that slides to the next one, clear on the way and the same frost where it lands', async () => {
  const { page, errors } = await open({ width: 1920, height: 1040 }, { nav: 'top', glassStyle: 'liquid', dashWorld: 'all', dashAccounts: [] });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-bar-world="all"] > [data-pill]');
  await page.waitForTimeout(800);
  const seen = await page.evaluate(async () => {
    const strip = document.querySelector('[data-bar-world="all"]').parentElement;
    // It is lifted (data-lg-rest gone) for as long as it slides, however few frames this machine draws of it.
    const fill = () => { const g = getComputedStyle(strip.querySelector('[data-pill]')); return g.backgroundImage + g.backgroundColor; };
    const before = fill();
    let slid = false;
    new MutationObserver(() => { slid ||= !!strip.querySelector('[data-pill]:not([data-lg-rest])'); }).observe(strip, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-lg-rest'], attributeOldValue: true });
    document.querySelector('[data-bar-world="backtest"]').click();
    const landed = () => slid && strip.querySelector('[data-bar-world="backtest"] > [data-pill][data-lg-rest]');
    for (const t0 = performance.now(); performance.now() - t0 < 6000 && !landed();) await new Promise((r) => requestAnimationFrame(r));
    // It frosts over as it lands, in a third of a second (longer on a slow machine).
    for (const t0 = performance.now(); performance.now() - t0 < 4000 && !(landed() && fill() === before);) await new Promise((r) => setTimeout(r, 100));
    return { slid, before, after: fill(), home: strip.querySelector('[data-pill]').parentElement.dataset.barWorld };
  });
  expect(seen.slid && seen.before === seen.after && seen.home === 'backtest', JSON.stringify(seen));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Dates: every date field opens the app\'s own calendar, a pick is saved like a typed one, and Escape closes only it', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`);
  // A field of the page's own, with limits, in a window that closes on Escape.
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.innerHTML = '<input id="e2e-d" type="date" min="2026-11-05" value="2026-11-14" style="position:fixed;left:300px;top:200px;z-index:99"><input id="e2e-t" type="datetime-local" value="2026-11-14T09:45" style="position:fixed;left:700px;top:200px;z-index:99">';
    document.body.append(d);
    window.__heard = []; for (const id of ['e2e-d', 'e2e-t']) document.getElementById(id).addEventListener('change', (e) => window.__heard.push(e.target.value));
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__escaped = true; });
  });
  await page.click('#e2e-d');
  await page.waitForSelector('[data-date-picker] [data-pick-day="2026-11-14"][aria-pressed="true"]');
  await page.waitForTimeout(900);
  expect(await page.isDisabled('[data-pick-day="2026-11-04"]'), 'a day before the field\'s first is off');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-date-picker]', { state: 'detached' });
  expect(!(await page.evaluate(() => window.__escaped)), 'Escape went no further');
  await page.click('#e2e-d');
  await page.waitForSelector('[data-date-picker]'); await page.waitForTimeout(900);
  await page.click('[data-pick-on]'); await page.click('[data-pick-day="2026-12-03"]');
  await page.waitForSelector('[data-date-picker]', { state: 'detached' });
  await page.click('#e2e-t');
  await page.waitForSelector('[data-date-picker] [data-pick-time]'); await page.waitForTimeout(900);
  await page.click('[data-pick-hour="14"]'); await page.click('[data-pick-minute="30"]'); await page.click('[data-pick-done]');
  await page.waitForSelector('[data-date-picker]', { state: 'detached' });
  const heard = await page.evaluate(() => window.__heard);
  expect(heard[0] === '2026-12-03' && heard.at(-1) === '2026-11-14T14:30', JSON.stringify(heard));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Under a big window the wallpaper rests and the page\'s cards keep their drawn glass, never blurring live; it moves again when the window closes', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:wallpaper', 'waves'); localStorage.setItem('signature:wallpaper-both', '1'); });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('canvas[data-wallpaper]', { state: 'attached' });
  await page.waitForTimeout(1500);
  const cards = () => page.evaluate(() => { const all = [...document.querySelectorAll('.lg-card')].filter((e) => e.offsetWidth && !e.closest('[role="dialog"], .lg-sheet')); return { all: all.length, blur: all.filter((e) => getComputedStyle(e).backdropFilter !== 'none').length, drawn: all.filter((e) => e.dataset.drawn !== undefined).length }; });
  const frame = () => page.evaluate(() => document.querySelector('canvas[data-wallpaper]').dataset.wallpaperFrame);
  const good = (c) => c.all > 3 && c.blur === 0 && c.drawn === c.all;
  const before = await cards();
  await page.locator('[aria-label="Settings"]:visible').first().click();
  await page.waitForSelector('html[data-under-window]', { state: 'attached', timeout: 8000 });
  // A wallpaper that has just loaded shows itself for a few seconds first (SHOW_MS), then rests.
  await page.waitForFunction(() => { const n = document.querySelector('canvas[data-wallpaper]').dataset.wallpaperFrame, t = performance.now(); if (window.__f !== n) { window.__f = n; window.__t = t; } return t - window.__t > 1500; }, null, { timeout: 15000 });
  const under = await cards(), f = await frame();
  await page.waitForTimeout(900);
  expect(good(before) && good(under), `drawn before and under the window: ${JSON.stringify({ before, under })}`);
  expect(f === await frame(), 'the wallpaper rests under it');
  await page.keyboard.press('Escape');
  await page.waitForFunction((x) => !document.documentElement.hasAttribute('data-under-window') && document.querySelector('canvas[data-wallpaper]').dataset.wallpaperFrame !== x, f, { timeout: 8000 });
  const after = await cards();
  expect(good(after), `and still drawn once it is gone: ${JSON.stringify(after)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('A trade unrolls out of its row and rolls back into it, steps without moving, and leaves nothing behind', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:glass-power', 'strong'); localStorage.setItem('signature:glass-tier', 'full'); });
  // Even where slow flights have taken the glass down a step: the movement stays.
  await page.addInitScript(() => {
    sessionStorage.setItem('signature:glass-eased', '["flight"]');
    window.__flights = [];
    const real = Element.prototype.animate;
    Element.prototype.animate = function (...a) {
      if (a[1]?.id === 'lg-drop' && this.matches('[data-trade-window]')) {
        const box = (t) => { const m = new DOMMatrix(t); return { w: Math.round(m.a * this.offsetWidth), h: Math.round(m.d * this.offsetHeight) }; };
        window.__flights.push({ from: box(a[0][0].transform), to: box(a[0].at(-1).transform) });
      }
      return real.apply(this, a);
    };
  });
  await page.goto(`${BASE}/`);
  const row = page.locator('[data-library-row]:visible').nth(3);
  await row.waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  const size = await row.evaluate((el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
  const near = (a, b) => Math.abs(a.w - b.w) <= 2 && Math.abs(a.h - b.h) <= 2;
  await row.click();
  await page.waitForFunction(() => { const w = document.querySelector('[data-trade-window]'); return window.__flights.length === 1 && w && !w.style.transform && !w.getAnimations().length; }, null, { timeout: 8000 });
  const full = await page.locator('[data-trade-window]').evaluate((el) => ({ w: el.offsetWidth, h: el.offsetHeight, left: [...el.children].filter((c) => c.style.opacity || c.style.willChange).length }));
  let f = await page.evaluate(() => window.__flights);
  expect(near(f[0].from, size) && near(f[0].to, full) && !full.left, `out of its row: ${JSON.stringify({ size, full, f })}`);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(400);
  expect((await page.evaluate(() => window.__flights.length)) === 1, 'the next trade is there at once');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-trade-window]'), null, { timeout: 8000 });
  f = await page.evaluate(() => window.__flights);
  expect(f.length === 2 && near(f[1].from, full) && near(f[1].to, size), `back into a row: ${JSON.stringify(f)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Every wallpaper keeps the screen\'s own sharpness on a real graphics card, also one that eased off for being slow', async () => {
  const { page, errors } = await open({ width: 1000, height: 640 }, { nav: 'top', glassStyle: 'liquid' });
  // The browser here draws on the processor: its card is given a real one's name, and every drawing is slow.
  await page.addInitScript(() => {
    const get = WebGLRenderingContext.prototype.getParameter;
    WebGLRenderingContext.prototype.getParameter = function (n) { return n === 37446 ? 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)' : get.call(this, n); };
    sessionStorage.setItem('signature:glass-eased', JSON.stringify(['wallpaper']));
    localStorage.setItem('signature:wallpaper-both', '1');
  });
  for (const w of ['ribbon', 'waves', 'silk', 'slate', 'lines']) {
    await page.evaluate((k) => localStorage.setItem('signature:wallpaper', k), w);
    await page.goto(`${BASE}/dashboard`);
    await page.waitForFunction((k) => Number(document.querySelector(`canvas[data-wallpaper="${k}"]`)?.dataset.wallpaperFrame) > 9, w, { timeout: 20000 });
    const at = await page.evaluate(() => { const c = document.querySelector('canvas[data-wallpaper]'); return [c.width, c.height, Math.round(innerWidth * devicePixelRatio), Math.round(innerHeight * devicePixelRatio)]; });
    expect(at[0] === at[2] && at[1] === at[3], `${w}: ${at}`);
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The wallpaper freezes while another program is in front, and one chosen in Settings shows itself and rests like the last', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:wallpaper', 'midnight'); localStorage.setItem('signature:wallpaper-both', '1'); });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('canvas[data-wallpaper]', { state: 'attached' });
  await page.waitForTimeout(1500);
  const frame = () => page.evaluate(() => Number(document.querySelector('canvas[data-wallpaper]').dataset.wallpaperFrame));
  const drew = async (ms) => { const a = await frame(); await page.waitForTimeout(ms); return (await frame()) - a; };
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(200);
  expect(await drew(1200) === 0, 'frozen while another program is in front');
  const held = await frame();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForFunction((n) => Number(document.querySelector('canvas[data-wallpaper]').dataset.wallpaperFrame) > n, held, { timeout: 6000 });
  await page.locator('[aria-label="Settings"]:visible').first().click();
  await page.waitForSelector('html[data-under-window]', { state: 'attached', timeout: 8000 });
  await page.locator('[data-settings-cat="personal"]').click();
  await page.locator('[data-wallpaper-choice="waves"]').click();
  await page.waitForSelector('canvas[data-wallpaper="waves"][data-wallpaper-frame]', { state: 'attached', timeout: 6000 });
  await page.waitForTimeout(400);
  expect(await drew(1200) === 0, 'the new one rests under Settings too');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The glass kit: bars, New trade and Settings bend sharp at the rim over a frosted middle, the tab pill is a lens only while it moves, and Soft colour is its backdrop', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => localStorage.setItem('signature:wallpaper', 'soft'));
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-tab-capsule] > [data-strip-glass].lg', { timeout: 10000 });
  await page.waitForSelector('.lg-backdrop', { state: 'attached' });
  // Its filter is the one on screen, with the rim laid over the frost, and nothing it sits in blinds it.
  const lens = (sel) => page.evaluate((q) => {
    const el = document.querySelector(q), cs = getComputedStyle(el), f = document.getElementById(cs.backdropFilter.match(/#(lg-\d+)/)?.[1]);
    let blind = null;
    for (let p = el.parentElement; p && !blind; p = p.parentElement) { const c = getComputedStyle(p); if (c.backdropFilter !== 'none' || c.filter !== 'none' || Number(c.opacity) < 1 || c.maskImage !== 'none' || c.clipPath !== 'none') blind = p.className || p.tagName; }
    return { bends: f?.querySelectorAll('feDisplacementMap').length ?? 0, scale: Number(f?.querySelector('feDisplacementMap')?.getAttribute('scale')), rim: !!f?.querySelector('feMerge'), blind, position: cs.position };
  }, sel);
  for (const sel of ['[data-tab-capsule] > [data-strip-glass]', '[data-bar-switches] > [data-strip-glass]', '[data-bar-chips] > [data-strip-glass]', 'header [data-new-trade]']) {
    const l = await lens(sel);
    expect(l.bends === 3 && l.scale > 14 && l.rim && !l.blind, `${sel}: ${JSON.stringify(l)}`);
  }
  expect(await page.locator('.lg.lg-tint').count() === 1, 'New trade is the one tinted piece');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-new-trade]')).textShadow) === 'none', 'no glow on its words');
  expect(await page.locator('[data-tab-capsule] [data-lg-sel].lg').count() === 0, 'the pill lies flat at rest');
  await page.click('[data-tab="/study"]');
  await page.waitForFunction(() => { const e = document.querySelector('[data-tab="/study"] [data-lg-sel].lg'); return e && getComputedStyle(e).position === 'absolute'; }, null, { polling: 'raf', timeout: 8000 });
  await page.waitForFunction(() => document.querySelector('[data-tab="/study"] [data-lg-sel]:not(.lg)'), null, { timeout: 5000 });
  await page.locator('[aria-label="Settings"]:visible').first().click();
  await page.waitForFunction(() => document.querySelector('[data-settings-window].lg.lg-sheet') && !document.querySelector('[data-glass-drop]'), null, { timeout: 8000 });
  const set = await lens('[data-settings-window]');
  expect(set.bends === 3 && set.rim && !set.blind && set.position === 'fixed', `Settings: ${JSON.stringify(set)}`);
  const inside = await page.evaluate(() => { const w = document.querySelector('[data-settings-window]').getBoundingClientRect(), o = document.querySelector('[data-settings-options]'); const c = document.createElement('canvas').getContext('2d'); c.fillStyle = getComputedStyle(o).backgroundColor; c.fillRect(0, 0, 1, 1); return { alpha: c.getImageData(0, 0, 1, 1).data[3], glass: document.querySelectorAll('[data-settings-panel] :is(.lg, [data-lg-on])').length, names: document.querySelector('[data-settings-window] h2').getBoundingClientRect().left + 10 - w.left }; });
  expect(inside.alpha === 255 && inside.glass === 0 && inside.names >= 38, `the options are on a solid panel, nothing in the window is glass, and the names clear its bent rim: ${JSON.stringify(inside)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Cards show a drawn piece of the wallpaper: none blurs live, each keeps its glass through a tab switch, and no glass sits in something fading', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:wallpaper', 'waves'); localStorage.setItem('signature:wallpaper-both', '1'); });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('canvas[data-wallpaper]', { state: 'attached' });
  await page.waitForFunction(() => document.querySelectorAll('.lg-card[data-drawn]').length > 3, null, { timeout: 10000 });
  const still = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.lg-card')].filter((e) => e.offsetWidth && !e.closest('[role="dialog"], .lg-sheet'));
    const lit = (c) => { const x = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < x.length; i += 4) if (x[i] > 200) return true; return false; };
    return { cards: cards.length, blur: cards.filter((e) => getComputedStyle(e).backdropFilter !== 'none').length, empty: cards.filter((e) => { const c = e.querySelector(':scope > [data-card-glass] > canvas'), r = e.getBoundingClientRect(); return !c || (r.top < innerHeight && r.bottom > 0 && !lit(c)); }).length };
  });
  expect(still.cards > 3 && still.blur === 0 && still.empty === 0, `at rest: ${JSON.stringify(still)}`);
  const move = page.evaluate(async () => {
    let bare = 0, blind = 0, frames = 0;
    for (const t = performance.now(); performance.now() - t < 1500 || (frames < 8 && performance.now() - t < 10000);) {
      await new Promise((r) => requestAnimationFrame(r)); frames += 1;
      bare += [...document.querySelectorAll('[data-titlebar-space] + * .lg-card')].filter((e) => e.offsetWidth && e.dataset.drawn === undefined).length;
      for (const g of document.querySelectorAll('[data-titlebar-space] + * :is(.lg, .bar-ctl)')) for (let p = g.parentElement; p; p = p.parentElement) if (Number(getComputedStyle(p).opacity) < 0.99) { blind += 1; break; }
    }
    return { bare, blind, frames };
  });
  await page.locator('[data-tab="/path"]').first().click();
  const r = await move;
  await page.waitForURL('**/path', { timeout: 15000 });
  expect(r.frames > 3 && r.bare === 0 && r.blind === 0, `while switching: ${JSON.stringify(r)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('On a real graphics card New trade flies as liquid glass, one fill all the way and no fog behind it; the tabs fold with none lit and open out again', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:glass-power', 'strong'); localStorage.setItem('signature:glass-tier', 'full'); });
  await page.goto(`${BASE}/analytics`);
  await page.waitForSelector('html[data-power~="flight"]', { state: 'attached', timeout: 10000 });
  await page.waitForSelector('[data-tab-capsule] > [data-strip-glass].lg', { timeout: 10000 });
  const wide = await page.evaluate(() => document.querySelector('[data-tab-capsule]').offsetWidth);
  const button = page.locator('[data-new-trade]:visible').first();
  // The first time its lens is drawn on landing; from then on it is there for the flight.
  // (A slow machine draws a frame or two of a flight: too few to see the lens go on.)
  for (const round of [1, 2]) {
    await page.evaluate(() => {
      window.__seen = { fills: new Set(), lens: new Set(), frames: 0 };
      const until = performance.now() + 9000;
      (function look() {
        const s = document.querySelector('[data-sheet].lg');
        if (s?.dataset.glassDrop === 'open') { const g = getComputedStyle(s); window.__seen.fills.add(g.backgroundColor); window.__seen.lens.add(g.backdropFilter.includes('url(') ? 'lens' : g.backdropFilter); window.__seen.frames += 1; }
        if (performance.now() < until && !(s && s.dataset.glassDrop == null && window.__seen.frames)) requestAnimationFrame(look);
      })();
    });
    await button.click();
    await page.waitForFunction(() => { const s = document.querySelector('[data-sheet].lg'); return s && s.dataset.glassDrop == null && getComputedStyle(s).backdropFilter.includes('url('); }, null, { timeout: 15000 });
    const f = await page.evaluate(() => ({ fills: window.__seen.fills.size, lens: [...window.__seen.lens], frames: window.__seen.frames, wash: getComputedStyle(document.querySelector('[data-sheet]').closest('.fixed')).backgroundColor }));
    expect(f.frames > 0 && f.fills === 1, `one fill all the way: ${JSON.stringify(f)}`);
    expect(f.lens.every((x) => x === 'lens' || x.startsWith('blur(18px)')) && (round === 1 || f.frames < 6 || f.lens.includes('lens')), `its own frost, then its lens: ${JSON.stringify(f)}`);
    expect(/, 0\)$|^transparent$/.test(f.wash), `nothing laid over the page: ${f.wash}`);
    await page.waitForFunction((w) => document.querySelector('[data-tab-capsule]').offsetWidth < w - 60, wide, { timeout: 4000 });
    expect(await page.locator('[data-tab][aria-current]').count() === 0, 'no tab is lit');
    expect(await page.locator('[data-sheet] [data-close]').count() === 0, 'the button in the title bar is the one Close');
    await button.click();
    await page.waitForFunction((w) => !document.querySelector('[data-sheet]') && document.querySelector('[data-tab-capsule]').offsetWidth === w && document.querySelector('[data-tab="/analytics"][aria-current="page"]'), wide, { timeout: 8000 });
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('On a real graphics card a menu opens as the glass it will be: its edge bent from its first frames, its corner its own, never larger than at rest; a window lands with its rim lit', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:glass-power', 'strong'); localStorage.setItem('signature:glass-tier', 'full'); localStorage.removeItem('signature:glass-sizes'); });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('html[data-power~="flight"]', { state: 'attached', timeout: 10000 });
  await page.waitForSelector('[data-tab-capsule] > [data-strip-glass].lg', { timeout: 10000 });
  // Each flight is held at three moments and looked at: a slow machine draws too few frames of it to watch.
  await page.evaluate(() => {
    const was = Element.prototype.animate;
    window.__flight = [];
    Element.prototype.animate = function (k, o) {
      const a = was.call(this, k, o);
      if (window.__hold && o?.fill === 'both' && o.duration > 100) { a.pause(); window.__flight.push(a); }
      if (window.__hold && o?.id === 'lg-drop') { window.__el = this; window.__scales = k.flatMap((f) => (/scale\(([^)]+)\)/.exec(f.transform)?.[1] ?? '1').split(',').map(Number)); }
      return a;
    };
  });
  const look = () => page.evaluate(() => { const c = getComputedStyle(window.__el); return { flying: window.__el.dataset.glassDrop ?? null, lens: c.backdropFilter.includes('url(') ? 'lens' : c.backdropFilter, corner: parseFloat(c.borderTopLeftRadius), rim: +getComputedStyle(window.__el, '::before').opacity }; });
  for (const [name, sel, kind] of [['Accounts', '[data-bar-accounts]', 'menu'], ['the reminders', 'header [data-bar-chips] button[aria-label*="eminder"]', 'menu'], ['New trade', '[data-new-trade]', 'window']]) {
    await page.evaluate(() => { window.__hold = true; window.__el = null; window.__flight = []; });
    await page.locator(sel).filter({ visible: true }).first().click();
    await page.waitForFunction(() => window.__el?.classList.contains('lg'), null, { timeout: 10000 });
    const seen = [];
    for (const at of [0.1, 0.5, 1]) {
      await page.evaluate((f) => { for (const a of window.__flight) a.currentTime = a.effect.getTiming().duration * f * 0.999; }, at);
      await page.waitForTimeout(at === 0.1 ? 700 : 150); // the first time long enough for what it lists to have come
      seen.push(await look());
    }
    const scales = await page.evaluate(() => Math.max(...window.__scales));
    await page.evaluate(() => { window.__hold = false; for (const a of window.__flight) a.finish(); });
    await page.waitForFunction(() => window.__el.dataset.glassDrop == null, null, { timeout: 8000 });
    const rest = await look(), last = seen.at(-1);
    expect(seen.every((s) => s.flying === 'open'), `${name} was looked at on its way: ${JSON.stringify(seen)}`);
    if (kind === 'menu') expect(seen.every((s) => s.lens === 'lens') && rest.lens === 'lens', `${name}: bent all the way: ${JSON.stringify([...seen, rest])}`);
    expect(Math.abs(last.corner - rest.corner) < 0.6, `${name}: lands with the corner it keeps: ${last.corner} then ${rest.corner}`);
    expect(Math.abs(last.rim - rest.rim) < 0.02 && rest.rim > 0.3, `${name}: its rim is lit as it lands: ${last.rim} then ${rest.rim}`);
    expect(scales <= 1.0001, `${name}: never larger than at rest, which kept its words soft until it was down: ${scales}`);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-glass-drop]') && (!window.__el.isConnected || getComputedStyle(window.__el).visibility === 'hidden'), null, { timeout: 8000 });
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('On a real graphics card the Settings window stays liquid while it scrolls; every pill is a clear lens on the way and frosted where it lands', async () => {
  const { page, errors } = await open({ width: 1600, height: 700 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:glass-power', 'strong'); localStorage.setItem('signature:glass-tier', 'full'); });
  await page.goto(`${BASE}/study`);
  await page.waitForSelector('html[data-power~="scroll"]', { state: 'attached', timeout: 10000 });
  await page.waitForTimeout(1200);
  const slides = async (box, click) => {
    await page.evaluate((b) => {
      window.__pill = { lens: false };
      const until = performance.now() + 2500;
      (function look() { const p = document.querySelector(`${b} [data-pill]:not([data-lg-rest])`); if (p?.classList.contains('lg')) window.__pill.lens = true; if (performance.now() < until) requestAnimationFrame(look); })();
    }, box);
    await click();
    await page.waitForFunction(() => window.__pill.lens, null, { timeout: 5000 });
    await page.waitForFunction((b) => { const p = document.querySelector(`${b} [data-pill]`); return p && p.dataset.lgRest != null && !p.classList.contains('lg'); }, box, { timeout: 5000 });
  };
  await slides('[data-tab-capsule]', () => page.locator('[data-tab="/analytics"]').click());
  await page.locator('[aria-label="Settings"]:visible').first().click();
  await page.waitForFunction(() => { const w = document.querySelector('[data-settings-window].lg'); return w && w.dataset.glassDrop == null && getComputedStyle(w).backdropFilter.includes('url('); }, null, { timeout: 12000 });
  await slides('[data-settings-window]', () => page.locator('[data-settings-cat]').filter({ hasText: 'Personalization' }).first().click());
  await page.waitForTimeout(700);
  const seen = await page.evaluate(async () => {
    const w = document.querySelector('[data-settings-window]');
    const box = [...w.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 60 && /auto|scroll/.test(getComputedStyle(e).overflowY));
    const out = new Set();
    for (let i = 0; box && i < 12; i++) { box.scrollBy(0, 20); await new Promise((f) => setTimeout(f, 40)); out.add(getComputedStyle(w).backdropFilter.includes('url(') && w.dataset.lgQuiet == null); }
    return { moved: box?.scrollTop ?? 0, liquid: [...out] };
  });
  expect(seen.moved > 40 && seen.liquid.length === 1 && seen.liquid[0], `liquid all the way: ${JSON.stringify(seen)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

// The desktop app's picture of the page, stood in for by a screenshot taken just before (electron/main.js, page-picture).
async function withPagePicture(page) {
  await page.addInitScript(() => {
    window.signature = { isDesktop: false, platform: 'win32', windowOnScreen: async () => true, onWindowFocus: () => () => {}, setTitleBarTheme: () => {}, pagePicture: async () => { window.__asked = (window.__asked ?? 0) + 1; return window.__page ?? null; } };
    window.__take = async (png) => {
      const image = new Image(); image.src = `data:image/png;base64,${png}`; await image.decode();
      const at = (w, h) => {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const g = c.getContext('2d'); g.drawImage(image, 0, 0, w, h);
        const data = new Uint8Array(g.getImageData(0, 0, w, h).data.buffer);
        for (let i = 0; i < data.length; i += 4) { const r = data[i]; data[i] = data[i + 2]; data[i + 2] = r; }
        return { width: w, height: h, data };
      };
      window.__page = { ...at(image.width, image.height), small: at(Math.round(image.width / 8), Math.round(image.height / 8)) };
    };
  });
  return async () => page.evaluate((png) => window.__take(png), (await page.screenshot()).toString('base64'));
}

await check('The dry run of the form while the app sits idle: once, never to be found, pressed or fetched for, gone at a press, and again once a minimised app is seen', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.addInitScript(() => {
    window.__runs = []; window.__hidden = sessionStorage.getItem('hidden') === '1';
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden });
    addEventListener('DOMContentLoaded', () => new MutationObserver((all) => {
      for (const m of all) for (const el of m.addedNodes) if (el.dataset?.rehearsal !== undefined) {
        const s = getComputedStyle(el);
        window.__runs.push({ seen: el.isConnected, words: el.textContent.length, faint: Number(s.opacity) < 0.005, inert: el.inert, pointer: s.pointerEvents,
          found: el.querySelectorAll('[id], [role], [name], [href], [src], [data-sheet], [data-capture-root], [data-new-trade], .lg, .lg-card, .glass, img, script').length });
        if (window.__press) { el.setAttribute('data-was', ''); dispatchEvent(new PointerEvent('pointerdown')); window.__stayed = document.querySelectorAll('[data-rehearsal]').length; }
      }
    }).observe(document.body, { childList: true }));
  });
  const runs = (n) => page.waitForFunction((n) => window.__runs.length >= n && !document.querySelector('[data-rehearsal]'), n, { timeout: 25000, polling: 50 });
  await page.goto(`${BASE}/analytics`);
  await runs(1);
  const [first] = await page.evaluate(() => window.__runs);
  expect(first.seen && first.words > 200 && first.faint && first.inert && first.pointer === 'none' && !first.found, `the form, out of reach: ${JSON.stringify(first)}`);
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => window.__runs.length) === 1, 'once is enough');
  // You are back while it is there: it is gone at once.
  await page.addInitScript(() => { window.__press = true; });
  await page.goto(`${BASE}/analytics`);
  await runs(1);
  expect(await page.evaluate(() => window.__stayed) === 0, 'a press puts it away');
  await page.locator('[data-new-trade]:visible').first().click();
  await page.waitForFunction(() => { const s = document.querySelector('[data-sheet]'); return s && s.dataset.glassDrop == null; }, null, { timeout: 15000 });
  // Started minimised: measured unseen, then drawn once it is seen.
  await page.evaluate(() => sessionStorage.setItem('hidden', '1'));
  await page.goto(`${BASE}/analytics`);
  await runs(1);
  expect(await page.evaluate(() => window.__runs[0].seen) === false, 'nothing is left on a page nobody sees');
  await page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
  await runs(2);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The dry run waits for an open window and comes right after it closes; put away by a press, it is tried again; the report says it was done', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.addInitScript(() => {
    window.__at = [];
    addEventListener('DOMContentLoaded', () => new MutationObserver((all) => {
      for (const m of all) for (const el of m.addedNodes) if (el.dataset?.rehearsal !== undefined) {
        window.__at.push(performance.now());
        if (window.__at.length === 1) dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      }
    }).observe(document.body, { childList: true }));
  });
  await page.goto(`${BASE}/analytics`);
  await page.locator('[aria-label="Settings"]:visible').first().click();
  await page.waitForSelector('[data-settings-window]');
  await page.waitForTimeout(5000);
  expect(await page.evaluate(() => window.__at.length) === 0, 'not under an open window');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-scrim]'), null, { polling: 20 });
  const closed = await page.evaluate(() => performance.now());
  await page.waitForFunction(() => window.__at.length >= 1, null, { timeout: 5000, polling: 20 });
  expect(await page.evaluate(() => window.__at[0]) - closed < 1500, 'right after it closed');
  await page.waitForFunction(() => window.__at.length >= 2 && !document.querySelector('[data-rehearsal]'), null, { timeout: 15000, polling: 50 });
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => window.__at.length) === 2, 'once it was drawn to its end, no more');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('In the desktop app New trade and Settings have their glass from one picture of the page: no live lens, bent at the rim, gone on closing; without a picture the lens is live', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:glass-power', 'strong'); localStorage.setItem('signature:glass-tier', 'full'); });
  const take = await withPagePicture(page);
  await page.goto(`${BASE}/analytics`);
  await page.waitForSelector('[data-tab-capsule] > [data-strip-glass].lg', { timeout: 10000 });
  await page.waitForTimeout(1500);
  const landed = (sel) => page.waitForFunction((q) => { const w = document.querySelector(q); return w && w.style.visibility !== 'hidden' && w.dataset.glassDrop == null; }, sel, { timeout: 15000 });
  const read = (sel) => page.evaluate((q) => {
    const w = document.querySelector(q), box = w.querySelector(':scope > [data-window-picture]');
    if (!box) return { pictured: false, blur: getComputedStyle(w).backdropFilter };
    const [soft, rim] = box.querySelectorAll('canvas'), r = w.getBoundingClientRect(), s = soft.getBoundingClientRect();
    return { pictured: true, blur: getComputedStyle(w).backdropFilter, page: [Math.round(s.left), Math.round(s.top), Math.round(s.width), Math.round(s.height)], rim: [rim.width - Math.round(r.width), rim.height - Math.round(r.height)], asked: window.__asked };
  }, sel);
  const settings = page.locator('[aria-label="Settings"]:visible').first(), trade = page.locator('[data-new-trade]:visible').first();
  for (const [sel, button] of [['[data-settings-window]', settings], ['[data-sheet]', trade]]) {
    await take();
    await button.click();
    await landed(sel);
    const at = await read(sel);
    expect(at.pictured && at.blur === 'none', `${sel}: ${JSON.stringify(at)}`);
    expect(at.page.join() === '0,0,1600,950' && Math.abs(at.rim[0]) <= 1 && Math.abs(at.rim[1]) <= 1, `the page in it lies exactly over the page: ${JSON.stringify(at)}`);
    if (sel === '[data-sheet]') { await page.locator('[data-gate-noplan]').click({ timeout: 1500 }).catch(() => {}); await button.click(); } else await page.keyboard.press('Escape');
    await page.waitForFunction((q) => !document.querySelector(q) && !document.querySelector('[data-window-picture]'), sel, { timeout: 8000 });
  }
  // The look of the page changes while it is open: the picture is of another page now, and the lens takes over.
  await take();
  await settings.click(); await landed('[data-settings-window]');
  await page.evaluate(() => { document.documentElement.dataset.wallpaper = 'test'; });
  await page.waitForFunction(() => { const w = document.querySelector('[data-settings-window]'); return w.dataset.pictured === undefined && getComputedStyle(w).backdropFilter.includes('url('); }, null, { timeout: 8000 });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-settings-window]'), null, { timeout: 8000 });
  // Another look again, so the last picture taken does not stand in for the one that never comes.
  await page.evaluate(() => { window.signature.pagePicture = async () => null; document.documentElement.dataset.wallpaper = 'other'; });
  await settings.click(); await landed('[data-settings-window]');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-settings-window]')).backdropFilter.includes('url('), null, { timeout: 8000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Settings keeps its frost while the pill slides from one category to the next: the page never shows through', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:glass-power', 'strong'); localStorage.setItem('signature:glass-tier', 'full'); });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-tab-capsule] > [data-strip-glass].lg', { timeout: 10000 });
  await page.locator('[aria-label="Settings"]:visible').first().click();
  await page.waitForFunction(() => { const w = document.querySelector('[data-settings-window].lg'); return w && w.dataset.glassDrop == null && getComputedStyle(w).backdropFilter !== 'none'; }, null, { timeout: 12000 });
  const seen = await page.evaluate(async () => {
    const w = document.querySelector('[data-settings-window]'); let bare = 0, slid = 0, looks = 0;
    for (const id of ['keys', 'rubric', 'appearance']) {
      w.querySelector(`[data-settings-cat="${id}"]`).click();
      for (const t = performance.now(); performance.now() - t < 900;) { await new Promise((r) => requestAnimationFrame(r)); looks += 1; if (w.querySelector('[data-pill].lg')) slid += 1; if (getComputedStyle(w).backdropFilter === 'none') bare += 1; }
    }
    return { bare, slid, looks };
  });
  expect(seen.slid > 0 && seen.bare === 0, JSON.stringify(seen));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Seven clicks on the version open the hidden Performance page: it times the two windows, switches parts off and hides again', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(1500);
  const settings = page.locator('[aria-label="Settings"]:visible').first();
  await settings.click();
  await page.click('[data-settings-cat="updates"]');
  expect(await page.locator('[data-settings-cat="performance"]').count() === 0, 'not listed before');
  await page.waitForTimeout(500);
  for (let i = 0; i < 7; i++) await page.click('[data-update-line]', { delay: 10 });
  await page.waitForSelector('[data-performance-page]');
  await page.waitForFunction(() => /\d ms/.test(document.querySelector('[data-perf-now]').textContent) && /\d Hz/.test(document.querySelector('[data-perf-now]').textContent), null, { timeout: 12000 });
  await page.click('[data-settings-cat="keys"]');
  await page.waitForTimeout(900);
  await page.click('[data-settings-cat="performance"]');
  await page.waitForFunction(() => /Settings category/.test(document.querySelector('[data-perf-notes]')?.textContent ?? ''), null, { timeout: 5000 });
  const wall = page.locator('[data-perf-parts]').getByRole('switch', { name: 'Shadows' });
  await wall.click();
  expect(await page.evaluate(() => document.documentElement.dataset.perfOff) === 'shadows', 'a part switched off');
  await wall.click();
  expect(await page.evaluate(() => document.documentElement.dataset.perfOff) === undefined, 'and back');
  const fit = await page.evaluate(() => { const b = document.querySelector('[data-settings-body]'); return b.scrollHeight - b.clientHeight; });
  expect(fit <= 1, `it fits without scrolling: ${fit} px over`);
  await page.click('[data-perf-hide]');
  await page.waitForFunction(() => !document.querySelector('[data-settings-cat="performance"]') && !document.querySelector('[data-performance-page]'));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Buttons are one family on every tab: a capsule of the same few sizes, and what is picked in a row is the raised one, never a filled one', async () => {
  const { page, errors } = await open({ width: 1700, height: 1000 }, { nav: 'top', glassStyle: 'liquid' });
  for (const u of ['/', '/calendar', '/path', '/study', '/strategy', '/consistency', '/reports']) {
    await page.goto(`${BASE}${u}`);
    await page.waitForTimeout(900);
    const odd = await page.evaluate(() => [...document.querySelectorAll('.ui-btn, .ui-chip, .ui-switch')].filter((e) => e.offsetWidth).flatMap((e) => {
      const g = getComputedStyle(e), line = e.scrollHeight < 48, h = e.offsetHeight, name = `${e.textContent.trim().slice(0, 24)} ${h}px ${g.fontSize}`;
      if (line && ![24, 28, 32, 42].some((x) => Math.abs(h - x) <= 1)) return [name];
      if (parseFloat(g.borderTopLeftRadius) < Math.min(h, e.offsetWidth) / 2 - 1) return [`${name} corner ${g.borderTopLeftRadius}`];
      return [];
    }));
    expect(!odd.length, `${u}: ${odd.slice(0, 5).join(' ; ')}`);
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('New trade opens over the screen you are on: its switches stay, no tab is lit until it closes, the button says Close and closes, the clock moves by itself', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => localStorage.setItem('signature.lastAccount', 'Backtest (FX Replay)'));
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-bar-accounts]:visible');
  const button = page.locator('[data-new-trade]:visible').first();
  await button.click();
  await page.waitForSelector('[data-capture-root] [data-sheet]:not([data-glass-drop])', { timeout: 10000 });
  expect(await page.locator('[data-tab][aria-current="page"]').count() === 0, 'no tab is lit while it is open');
  expect(await page.locator('[data-bar-accounts]:visible').count() === 1, 'the switches stay');
  expect(await button.getAttribute('aria-label') === 'Close New trade', 'the button is Close');
  // With a replay under way and no day locked, the clock waits for this answer; and only a timed account has a ring.
  const gate = page.locator('[data-replay-gate]');
  if (await gate.waitFor({ timeout: 2500 }).then(() => true, () => false)) { await page.locator('[data-gate-noplan]').click(); await gate.waitFor({ state: 'detached' }); }
  const ring = () => page.evaluate(() => getComputedStyle([...document.querySelectorAll('[data-timer] circle')].at(-1)).strokeDasharray);
  const a = await ring(); await page.waitForTimeout(2400);
  let b = await ring();
  for (let i = 0; i < 12 && b === a; i += 1) { await page.waitForTimeout(500); b = await ring(); }
  expect(a !== b, `the ring moves with nothing clicked: ${a} → ${b}`);
  await page.waitForTimeout(800);
  await button.click();
  await page.waitForFunction(() => location.pathname === '/dashboard' && !document.querySelector('[data-capture-root] [data-sheet]'), null, { timeout: 8000 });
  expect(await button.getAttribute('aria-label') === null, 'and New trade again');
  await page.waitForSelector('[data-tab="/dashboard"][aria-current="page"]', { timeout: 4000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('On a real graphics card New trade is its own button, stretched: over the bar, never smaller than the button, back into it, and the page keeps its address', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:glass-power', 'strong'); localStorage.setItem('signature:glass-tier', 'full'); });
  const take = await withPagePicture(page);
  await page.goto(`${BASE}/analytics?tab=overview&src=all`);
  await page.waitForSelector('html[data-power~="flight"]', { state: 'attached', timeout: 10000 });
  await page.waitForSelector('[data-tab-capsule] > [data-strip-glass].lg', { timeout: 10000 });
  await page.waitForTimeout(1500);
  const address = await page.evaluate(() => location.pathname + location.search);
  await take();
  const trade = page.locator('[data-new-trade]:visible').first();
  const from = await trade.boundingBox();
  // Every pose of the flight, read from its own keyframes: a slow machine draws only a few of them.
  const watch = () => page.evaluate(() => {
    window.__flight = null;
    const until = performance.now() + 9000;
    (function look() {
      const s = document.querySelector('[data-sheet]'), a = s?.getAnimations().find((x) => x.id === 'lg-drop');
      if (a) window.__flight = { over: s.closest('[data-capture-root]').dataset.over != null, w: a.effect.getKeyframes().map((k) => new DOMMatrix(k.transform).a * s.offsetWidth) };
      else if (performance.now() < until) requestAnimationFrame(look);
    })();
  });
  await watch();
  await trade.click();
  await page.waitForFunction(() => window.__flight, null, { timeout: 15000 });
  const out = await page.evaluate(() => window.__flight);
  expect(out.over && Math.abs(out.w[0] - from.width) < 14 && Math.min(...out.w) >= out.w[0] - 1, `it grows from the button's own size: ${from.width} → ${out.w.slice(0, 5)}`);
  await page.waitForFunction(() => { const w = document.querySelector('[data-sheet]'); return w && w.dataset.glassDrop == null && w.closest('[data-capture-root]').dataset.over == null; }, null, { timeout: 15000 });
  await page.locator('[data-gate-noplan]').click({ timeout: 1500 }).catch(() => {});
  await watch();
  await trade.click();
  await page.waitForFunction(() => window.__flight, null, { timeout: 8000 });
  const back = await page.evaluate(() => window.__flight);
  expect(back.w.at(-1) < 160 && back.w.every((w, i) => !i || w <= back.w[i - 1] + 0.5), `back into the button: ${back.w.slice(-3)}`);
  await page.waitForFunction(() => !document.querySelector('[data-capture-root]'), null, { timeout: 8000 });
  expect(await page.evaluate(() => location.pathname + location.search) === address, `the page keeps its address: ${address}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('On a real graphics card a menu and a dialog are what was pressed, stretched, and go back into it; Settings by its key comes from its button, whatever has the focus', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.setItem('signature:glass-power', 'strong'); localStorage.setItem('signature:glass-tier', 'full'); });
  await page.addInitScript(() => {
    // The first and last box of every flight, and whether it ever looked like a droplet.
    window.__flights = []; window.__droplet = false;
    const was = Element.prototype.animate;
    Element.prototype.animate = function (k, o) {
      if (o?.id === 'lg-drop') {
        const t = this.style.transform; this.style.transform = 'none'; const r = this.getBoundingClientRect(); this.style.transform = t;
        const at = (f) => { const m = new DOMMatrix(f.transform); return { x: r.left + r.width / 2 + m.e, y: r.top + r.height / 2 + m.f, w: this.offsetWidth * m.a, h: this.offsetHeight * m.d }; };
        window.__flights.push({ dir: this.dataset.glassDrop, ms: o.duration, a: at(k[0]), z: at(k.at(-1)) });
        new MutationObserver(() => { if (this.dataset.droplet != null) window.__droplet = true; }).observe(this, { attributes: true });
      }
      return was.call(this, k, o);
    };
  });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('html[data-power~="flight"]', { state: 'attached', timeout: 10000 });
  await page.waitForTimeout(1200);
  const is = (box, b) => Math.abs(box.w - b.width) < 3 && Math.abs(box.h - b.height) < 3 && Math.hypot(box.x - b.x - b.width / 2, box.y - b.y - b.height / 2) < 6;
  const landed = (sel) => page.waitForFunction((q) => { const e = document.querySelector(q); return e && e.dataset.glassDrop == null && !e.style.transform; }, sel, { timeout: 10000 });
  for (const [name, opener, sel, key] of [
    ['accounts menu', '[data-bar-accounts]:visible', '[data-filter-panel]'],
    ['share dialog', '[data-share-open="week"]:visible', '[data-share-sheet]'],
    ['Settings by its key', 'button[aria-label="Settings"]:visible', '[data-settings-window]', 's'],
  ]) {
    const from = page.locator(opener).first(), b = await from.boundingBox();
    await page.evaluate(() => { window.__flights = []; });
    if (key) { await page.locator('[data-tab="/journal"]').first().focus(); await page.keyboard.press(key); } else await from.click();
    await page.waitForSelector(sel, { timeout: 8000 });
    await landed(`:is([data-liquid], [role="dialog"]):is(${sel}, :has(${sel}))`);
    await page.keyboard.press('Escape');
    await page.waitForSelector(sel, { state: 'detached', timeout: 8000 });
    const f = await page.evaluate(() => window.__flights);
    expect(f.length === 2 && is(f[0].a, b) && is(f[1].z, b), `${name}: out of its button and back into it: ${JSON.stringify([b, f])}`);
    expect(name !== 'accounts menu' || f[1].ms < 220, `a menu closes quickly: ${f[1]?.ms}`);
  }
  expect(!(await page.evaluate(() => window.__droplet)), 'never a droplet');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Path: a finished step is one line with its results, opens, and goes back to one line', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/path`);
  await page.waitForSelector('[data-path-step]');
  const n = await page.locator('[data-path-unfold]').count();
  expect(n > 0 && await page.locator('[data-path-unfold] [data-path-results]').count() > 0, `a finished step says what it came to: ${n}`);
  await page.locator('[data-path-unfold]').first().click();
  await page.locator('[data-path-fold]').first().waitFor();
  expect(await page.locator('[data-path-unfold]').count() === n - 1, 'open');
  expect(/Minimize/.test(await page.locator('[data-path-fold]').first().innerText()), 'the way back is in words');
  await page.locator('[data-path-fold]').first().click();
  await page.waitForFunction((k) => document.querySelectorAll('[data-path-unfold]').length === k, n, { timeout: 5000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Consistency: days off are added in one tap or by dates, the week and the streak skip them, and they can be removed', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  const read = () => page.evaluate(async () => (await (await fetch('/api/consistency?today=2031-06-06&from=2031-06-02')).json()));
  await page.goto(`${BASE}/consistency`);
  await page.locator('[data-days-off-open]').click();
  await page.waitForSelector('[data-days-off]');
  expect(await page.locator('[data-days-off-quick]').count() >= 1, 'one tap for the usual ones');
  await page.locator('[data-days-off-from]').fill('2031-06-03');
  await page.locator('[data-days-off-to]').fill('2031-06-04');
  await page.locator('[data-days-off-name]').fill('Holiday');
  await page.locator('[data-days-off-add]').click();
  await page.waitForSelector('[data-days-off-row="2031-06-03"]', { timeout: 5000 });
  const r = await read();
  expect(r.days.map((d) => d.tradingDay).join() === 'true,false,false,true,true' && r.days[1].holiday === 'Holiday', `skipped: ${JSON.stringify(r.days.map((d) => [d.day, d.tradingDay, d.holiday]))}`);
  const bad = await page.evaluate(async () => (await fetch('/api/consistency/off', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ breaks: [{ from: '2031-06-09', to: '2031-06-01' }] }) })).status);
  expect(bad === 400, 'a backwards range is refused');
  await page.locator('[data-days-off-row="2031-06-03"] button').click();
  await page.waitForFunction(() => !document.querySelector('[data-days-off-row]'), null, { timeout: 5000 });
  expect((await read()).days.every((d) => d.tradingDay), 'and back to trading days');
  await page.context().close();
  // The refused range above is logged by the browser as a failed request.
  expect(!errors.filter((e) => !/400/.test(e)).length, errors.join(' | '));
});

await check('The title bar switches open and close with the screen instead of jumping', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/study`);
  await page.waitForSelector('[data-bar-switches]');
  const narrow = await page.evaluate(() => document.querySelector('[data-bar-switches]').offsetWidth);
  // It grows out of the eye in one go: every width on the way larger than the one before, never past its end, then still.
  await page.evaluate(() => { const strip = document.querySelector('[data-bar-switches]'); window.__widths = []; new ResizeObserver(() => window.__widths.push(strip.offsetWidth)).observe(strip); });
  await page.locator('[data-tab="/dashboard"]').first().click();
  await page.waitForFunction((w) => document.querySelectorAll('[data-bar-group]').length === 2 && document.querySelector('[data-bar-switches]').offsetWidth > w + 150, narrow, { timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('[data-bar-switches]').getAnimations({ subtree: true }).some((a) => a.id === 'bar-group'), null, { timeout: 10000 });
  await page.waitForTimeout(300);
  const widths = await page.evaluate(() => [...new Set(window.__widths)]), end = await page.evaluate(() => document.querySelector('[data-bar-switches]').offsetWidth);
  expect(widths.length > 3 && widths[0] === narrow && widths.at(-1) === end && widths.every((w, i) => !i || w > widths[i - 1]), `from the eye to the whole filter, growing all the way to ${end}: ${widths.join(', ')}`);
  await page.locator('[data-tab="/study"]').first().click();
  await page.waitForFunction((w) => Math.abs(document.querySelector('[data-bar-switches]').offsetWidth - w) < 2, narrow, { timeout: 10000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The glass kit on windows and menus: each bends at its rim round a calm ground, stays in its place, and holds no other glass', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  for (const [name, show, sel] of [
    ['check-in', () => page.evaluate(() => window.dispatchEvent(new CustomEvent('signature:checkin-open', { detail: 'morning' }))), '[role="dialog"][data-motion-kind]'],
    ['Theme studio', () => page.keyboard.press('l'), '[data-theme-studio]'],
    ['accounts', () => page.locator('[data-filter-chip]:visible').first().click(), '[data-filter-panel]'],
    ['New trade', () => page.locator('[data-new-trade]:visible').first().click(), '[data-capture-root] [data-sheet]'],
  ]) {
    await page.goto(`${BASE}/dashboard`); await page.waitForTimeout(900);
    await show();
    // Landed, and its lens built.
    await page.waitForFunction((q) => { const e = document.querySelector(q); return e?.matches('.lg.lg-sheet.lg-read:not([data-glass-drop])') && /#lg-/.test(getComputedStyle(e).backdropFilter); }, sel, { timeout: 15000 }).catch(() => expect(false, `${name}: no lens at rest`));
    const r = await page.evaluate((q) => {
      const e = document.querySelector(q), b = e.getBoundingClientRect(), g = getComputedStyle(e, '::after');
      const c = document.createElement('canvas').getContext('2d'); c.fillStyle = g.backgroundColor; c.fillRect(0, 0, 1, 1);
      return { seen: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.width > 200, ground: c.getImageData(0, 0, 1, 1).data[3] / 255, shown: g.opacity, inside: e.querySelectorAll('.lg, [data-lg-on]').length };
    }, sel);
    expect(r.seen && r.ground > 0.55 && r.shown === '1' && r.inside === 0, `${name}: ${JSON.stringify(r)}`);
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The accounts menu: the fourth choice in the title bar, in both layouts; no Filters on the pages; Cards opens on its own', async () => {
  for (const nav of ['top', 'side']) {
    const { page, errors } = await open({ width: 1600, height: 950 }, { nav, dashWorld: 'all', dashAccounts: [], dashFilters: { period: 'all', sessions: [], dirs: [], pregraded: false } });
    for (const url of ['/dashboard', '/analytics', '/calendar']) {
      await page.goto(BASE + url); await page.waitForSelector('[data-bar-accounts]:visible');
      expect(await page.locator('[data-filter-chip]:visible').count() === 1, `${nav} ${url}: one place to filter`);
    }
    await page.goto(`${BASE}/dashboard`);
    const menu = page.locator('[data-bar-accounts]:visible');
    await menu.click();
    const panel = page.locator('[data-filter-panel]');
    await panel.waitFor(); await page.waitForTimeout(1200);
    const b = await panel.boundingBox();
    expect(b.x >= 0 && b.x + b.width <= 1600 && b.y + b.height <= 950, `${nav}: inside the window ${JSON.stringify(b)}`);
    const first = panel.locator('[data-filter-row="Accounts"] button').first();
    const name = (await first.innerText()).trim();
    await first.click();
    await page.waitForFunction((n) => [...document.querySelectorAll('[data-bar-accounts]')].some((e) => e.textContent.includes(n)), name, { timeout: 4000 });
    if (nav === 'top') expect(await page.locator('[data-bar-world][aria-pressed="true"]').count() === 0, 'All is not lit while an account is picked');
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached', timeout: 4000 });
    if (nav === 'top') await page.click('[data-bar-world="all"]'); else await page.locator('[data-bar-world-next]:visible').click();
    await page.waitForFunction(() => document.querySelector('[data-filter-chip]')?.getAttribute('data-filter-chip') === '0', null, { timeout: 4000 });
    await page.locator('[data-dash-action="cards"]:visible').first().click();
    await page.waitForSelector('[data-dash-arrange]');
    expect(await page.locator('[data-dash-row-editor]').isVisible(), 'Cards opens on its own');
    await page.context().close();
    expect(!errors.length, errors.join(' | '));
  }
});

await check('The morning check-in is one screen, nothing to scroll; a window that does scroll keeps its glass to the foot', async () => {
  for (const [width, height] of [[1440, 900], [1280, 760]]) {
    const { page, errors } = await open({ width, height }, { nav: 'top', glassStyle: 'liquid' });
    await page.goto(`${BASE}/dashboard`); await page.waitForTimeout(800);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('signature:checkin-open', { detail: 'morning' })));
    await page.waitForSelector('[data-checkin-columns]'); await page.waitForTimeout(1200);
    const news = page.locator('[role="radio"], button').filter({ hasText: /^Medium$/ }).first();
    if (await news.count()) { await news.click(); await page.waitForTimeout(500); }
    const m = await page.evaluate(() => { const w = document.querySelector('[data-checkin-columns]').closest('[data-window-scroll]'); return { over: w.scrollHeight - w.clientHeight }; });
    expect(m.over <= 1, `${width}×${height}: ${m.over} px to scroll`);
    if (width === 1280) {
      // The same window with no room: its words scroll, its glass does not.
      await page.setViewportSize({ width: 1000, height: 560 }); await page.waitForTimeout(900);
      const g = await page.evaluate(() => { const w = document.querySelector('[data-checkin-columns]').closest('[data-window-scroll]'); w.scrollTop = 9999; const d = w.closest('[role="dialog"]'); return { moved: w.scrollTop, panel: d.scrollHeight - d.clientHeight, top: d.scrollTop }; });
      expect(g.moved > 50 && g.panel <= 1 && g.top === 0, JSON.stringify(g));
    }
    await page.context().close();
    expect(!errors.length, errors.join(' | '));
  }
});

await check('Cold Read on a loaded day: a random moment, no date, what price did next; nothing saved, nothing in the figures', async () => {
  const { page, errors } = await open({ width: 1500, height: 950 });
  await page.goto(`${BASE}/study`);
  await page.click('[data-study-tab="cold"]');
  await page.waitForSelector('[data-cold-days]');
  const n = await page.locator('[data-cold-stats]').getAttribute('data-cold-n');
  await page.click('[data-cold-day]');
  await page.waitForSelector('[data-cold-item="day"][data-cold-state="reading"]');
  await page.waitForSelector('[data-replay-chart]');
  expect(!/20\d\d/.test(await page.locator('[data-cold-item]').innerText()), 'no date before the answer');
  for (const r of ['row_sweep', 'row_inversion', 'row_path', 'row_target']) await page.click(`[data-cold-row="${r}"] [data-option="1"]`);
  await page.click('[data-cold-pass]');
  await page.waitForSelector('[data-cold-moved]');
  expect(/20\d\d/.test(await page.textContent('[data-cold-when]')), 'the date now');
  await page.click('[data-cold-next]');
  await page.waitForSelector('[data-cold-item="day"][data-cold-state="reading"]');
  await page.reload();
  await page.click('[data-study-tab="cold"]').catch(() => {});
  await page.waitForSelector('[data-cold-stats]');
  expect(await page.locator('[data-cold-stats]').getAttribute('data-cold-n') === n, 'the figures are as they were');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Cold Read on a loaded day has a result: stop and target by clicks, won or lost, counted for the day and in the Reads ring, apart from the trades', async () => {
  const { page, errors } = await open({ width: 1500, height: 950 });
  const over = async () => (await page.request.get(`${BASE}/api/cold-read`)).json();
  await page.goto(`${BASE}/study?tab=cold`);
  await page.waitForSelector('[data-cold-goal]');
  const before = await over();
  await page.click('[data-cold-day]');
  await page.waitForSelector('[data-cold-item="day"][data-cold-state="reading"]');
  await page.waitForSelector('[data-replay-chart] canvas'); await page.waitForTimeout(500);
  for (const r of ['row_sweep', 'row_inversion', 'row_path', 'row_target']) await page.click(`[data-cold-row="${r}"] [data-option="2"]`);
  await page.click('[data-cold-take]');
  expect(/long or short/i.test(await page.textContent('[data-cold-msg]')), 'a side is asked for');
  await page.click('[data-cold-order] [data-option="Long"]');
  const box = await page.locator('[data-replay-chart]').boundingBox();
  const set = async (k) => { for (const y of k === 'stop' ? [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2] : [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]) {
    if (/\d/.test(await page.textContent(`[data-cold-place="${k}"]`))) return true;
    await page.click(`[data-cold-place="${k}"]`); await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * y); await page.waitForTimeout(80);
  } return /\d/.test(await page.textContent(`[data-cold-place="${k}"]`)); };
  expect(await set('stop') && await set('target'), 'the stop and the target take a click on the chart');
  expect(/R planned/.test(await page.textContent('[data-cold-planned]')), 'the planned R follows');
  await page.click('[data-cold-take]');
  await page.waitForSelector('[data-cold-verdict]');
  expect(/^(Won|Lost|Breakeven) [+-]?\d/.test((await page.textContent('[data-cold-verdict]')).trim()), `won or lost: ${await page.textContent('[data-cold-verdict]')}`);
  const after = await over();
  expect(after.today.done === before.today.done + 1 && after.dayStats.taken.n === before.dayStats.taken.n + 1, 'counted today and in the loaded days');
  expect(after.stats.n === before.stats.n, 'never in the trades\' figures');
  await page.click('[data-cold-done]');
  await page.waitForSelector('[data-cold-day-stats]');
  await page.click('[data-cold-goal] [data-option="4"]');
  await page.waitForSelector('[data-cold-goal="4"]');
  await page.goto(`${BASE}/consistency`);
  await page.waitForSelector('[data-consistency-ring="prep"]');
  const today = (await (await page.request.get(`${BASE}/api/consistency?today=${new Date().toLocaleDateString('en-CA')}`)).json()).today;
  expect(today.reads?.goal === 4 && today.reads.done === after.today.done && today.rings.reads, `the ring: ${JSON.stringify(today.reads)}`);
  await page.request.post(`${BASE}/api/cold-read`, { data: { action: 'goal', goal: 0 } });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Replay: the hourly chart reads on into every loaded day before the ten', async () => {
  const { page, errors } = await open({ width: 1500, height: 950 });
  const o = await (await page.request.get(`${BASE}/api/replay-session`)).json();
  const id = o.open?.id ?? (await (await page.request.post(`${BASE}/api/replay-session`, { data: { action: 'start' } })).json()).id;
  const { bars } = await (await page.request.get(`${BASE}/api/replay-session/${id}`)).json();
  const { older } = await (await page.request.get(`${BASE}/api/replay-session/${id}?older=1`)).json();
  expect(older.length % 5 === 0, 'whole bars');
  if (older.length) expect(older[older.length - 5] < bars[0].t, 'only what comes before');
  const asked = []; page.on('request', (r) => { if (/older=1/.test(r.url())) asked.push(r.url()); });
  await page.goto(`${BASE}/replay`);
  await page.click('[data-replay-resume]');
  await page.waitForSelector('[data-replay-chart] canvas'); await page.waitForTimeout(800);
  // Before the plan is done its window lies over the chart; C looks at the chart.
  if (await page.locator('[data-scrim]').count()) await page.keyboard.press('c');
  await page.locator('[data-replay-tf] [data-option="4h"]').click(); await page.waitForTimeout(700);
  expect(asked.length === 1, `asked for once, when the candles ran out: ${asked.length}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Accounts menu: a row for each question, each on one line, its groove and pills round to the same measure', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 });
  await page.goto(`${BASE}/dashboard`); await page.click('[data-bar-accounts]:visible'); await page.waitForSelector('[data-filter-panel]'); await page.waitForTimeout(900);
  const m = await page.locator('[data-filter-row]').evaluateAll((els) => els.map((e) => { const p = e.querySelector('[data-filter-pill]'); return { row: e.dataset.filterRow, h: e.offsetHeight, r: parseFloat(getComputedStyle(e).borderRadius), pill: p.offsetHeight }; }));
  for (const x of m) expect((x.row === 'Accounts' || x.h === 36) && x.pill === 28 && Math.abs(x.r - 18) < 1, JSON.stringify(x));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Path: the strip\'s pill slides to the page picked, and stays on the one it opened', async () => {
  const { page, errors } = await open({ width: 1500, height: 950 });
  await page.goto(`${BASE}/path`); await page.waitForSelector('[data-horizon-tabs] [aria-current="page"] [data-pill]');
  const at = () => page.evaluate(() => document.querySelector('[data-horizon-tabs] [data-pill]')?.getBoundingClientRect().left ?? null);
  const from = await at();
  await page.click('[data-horizon-tabs] [data-option="trophies"]');
  const seen = []; for (let i = 0; i < 14; i++) { seen.push(await at()); await page.waitForTimeout(25); }
  await page.waitForURL(/h=trophies/); await page.waitForTimeout(700);
  const to = await at();
  expect(to > from + 100, `it ends on Trophies: ${from} → ${to}`);
  expect(seen.some((x) => x != null && x > from + 5 && x < to - 5), `it is seen on the way: ${seen.map(Math.round)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Path: from one path to another the title, the strip and the buttons stay in place, and only the words and cards change over', async () => {
  const { page, errors } = await open({ width: 1500, height: 950 }, { nav: 'top', glassStyle: 'liquid' });
  const made = await (await fetch(`${BASE}/api/path/paths`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create', template: 'life_goal', name: 'E2E switch' }) })).json();
  await page.goto(`${BASE}/path`); await page.waitForSelector('[data-path-tab]:not([aria-current])'); await page.waitForTimeout(500);
  await page.evaluate(() => { for (const q of ['[data-horizon-tabs]', '[data-path-actions]']) document.querySelector(q).__stays = true; });
  const stays = () => page.evaluate(() => ['[data-horizon-tabs]', '[data-path-actions]'].every((q) => document.querySelector(q)?.__stays === true));
  await page.locator('[data-path-tab]', { hasText: 'E2E switch' }).click();
  await page.waitForFunction(() => document.querySelector('[data-path-tab][aria-current="page"]')?.textContent.includes('E2E switch') && [...document.querySelectorAll('h1')].some((h) => h.textContent === 'E2E switch'));
  expect(await stays(), 'the same strip and buttons after picking another path');
  await page.click('[data-horizon-tabs] [data-option="next"]'); await page.waitForSelector('[data-horizons="next"]');
  expect(await stays(), 'and on Next');
  await page.click('[data-horizon-tabs] [data-option="now"]'); await page.waitForFunction(() => !document.querySelector('[data-horizons]') && document.querySelector('[data-path-step]'));
  expect(await stays(), 'and back on Now');
  expect(await page.evaluate(() => [...document.querySelectorAll('h1')].some((h) => h.textContent === 'E2E switch')), 'back on the path it left');
  await fetch(`${BASE}/api/path/paths`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', id: made.path?.id }) });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Accounts: the menu sits on whole pixels, so nothing in it moves as it lands', async () => {
  const { page, errors } = await open({ width: 1503, height: 951 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/dashboard`); await page.waitForSelector('[data-bar-accounts]');
  await page.locator('[data-bar-accounts]').first().click();
  await page.waitForSelector('[data-filter-panel]'); await page.waitForTimeout(1200);
  const r = await page.evaluate(() => { const b = document.querySelector('[data-filter-panel]').getBoundingClientRect(); return [b.left, b.top]; });
  expect(r.every((v) => Math.abs(v - Math.round(v)) < 0.02), `whole pixels: ${r}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Which trades: a slide cut short still lands, never left clear; a card has no light over it, only round it', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/calendar`); await page.waitForSelector('.lg-card[data-rim]'); await page.waitForTimeout(900);
  const rests = () => page.evaluate(() => document.querySelector('[data-bar-switches] [data-pill]').dataset.lgRest != null);
  // Accounts picked and the menu closed at once: the slide is dropped without a word.
  await page.locator('[data-bar-accounts]:visible').click(); await page.waitForSelector('[data-filter-panel]'); await page.waitForTimeout(800);
  const rows = page.locator('[data-filter-panel] button');
  for (const n of [0, 1, 2]) { await rows.nth(n).click(); await page.waitForTimeout(400); }
  await page.waitForTimeout(1200);
  await rows.nth(2).click(); await page.waitForTimeout(80); await page.keyboard.press('Escape');
  await page.locator('[data-tab-capsule] a[href="/dashboard"]').first().click(); await page.waitForTimeout(1800);
  expect(await rests(), 'the pill landed all the same');
  await page.goto(`${BASE}/calendar`); await page.waitForSelector('.lg-card[data-rim]'); await page.waitForTimeout(900);
  // Lit under the pointer or not, the rim is thin pieces: nothing that covers the card and has to be cut away.
  const card = page.locator('.lg-card[data-rim]').nth(1); await card.hover({ position: { x: 30, y: 8 } }); await page.waitForTimeout(500);
  const rim = await card.evaluate((e) => ['::before', '::after'].map((w) => { const c = getComputedStyle(e, w); return { cut: c.clipPath + c.maskImage, sizes: c.backgroundSize, fill: c.backgroundColor, on: c.visibility + c.opacity }; }));
  for (const r of rim) {
    expect(r.cut === 'nonenone' && /, 0\)$/.test(r.fill), `not cut, not filled: ${JSON.stringify(r)}`);
    const thin = r.sizes.split(/, (?![^(]*\))/).map((x) => Math.min(...(x.match(/(?:calc\([^)]*\)|[\d.]+px)/g) ?? ['999px']).map((v) => (v.startsWith('calc') ? 999 : parseFloat(v)))));
    expect(thin.length === 8 && thin.every((v) => v < 40), `eight thin pieces: ${r.sizes}`);
  }
  expect(rim[0].on === 'visible1', `lit under the pointer: ${rim[0].on}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Trades to Home: the accounts pill is there as it will stay, white with its shadow, never clear; it is as white as the tab’s, no later', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid', dashAccounts: ['Demo', 'Live'] });
  await page.goto(`${BASE}/`); await page.waitForSelector('[data-tab-capsule] .lg'); await page.waitForTimeout(900);
  const seen = await page.evaluate(async () => {
    const q = (s) => [...document.querySelectorAll(s)].find((e) => e.offsetWidth), out = { clear: 0, faded: 0, cut: 0, frames: 0 };
    q('[data-tab-capsule] a[href="/dashboard"]').click();
    for (const end = performance.now() + 2500; performance.now() < end;) {
      await new Promise((r) => requestAnimationFrame(r));
      const pill = q('[data-bar-accounts] [data-pill]');
      if (!pill) continue;
      const g = getComputedStyle(pill.closest('[data-bar-group]'));
      out.frames += 1; out.clear += pill.dataset.lgRest == null || pill.classList.contains('lg') ? 1 : 0;
      out.faded += Number(g.opacity) < 1 ? 1 : 0; out.cut += g.overflowY !== 'visible' ? 1 : 0;
    }
    return out;
  });
  expect(seen.frames > 5 && !seen.clear && !seen.faded && !seen.cut, `one look from its first frame: ${JSON.stringify(seen)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Market read: nothing picked, saved with a chart, the next one asks how it turned out, and it fits', async () => {
  const { page, errors } = await open({ width: 1503, height: 951 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/study?tab=market`); await page.waitForSelector('[data-market-page="empty"]');
  const tap = (g, x) => page.locator(`[data-replay-group="${g}"] button`, { hasText: x }).first().click();
  await page.click('[data-market-new]'); await page.waitForSelector('[data-market-read="new"]'); await page.waitForTimeout(1200);
  const opened = await page.evaluate(() => {
    const el = document.querySelector('[data-market-read]'); let box = el;
    while (box && !/auto/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    return { on: el.querySelectorAll('[aria-pressed="true"], [aria-checked="true"]').length, over: box ? box.scrollHeight - box.clientHeight : 0, last: el.querySelectorAll('[data-market-last]').length };
  });
  expect(opened.on === 0, `nothing starts picked: ${opened.on}`);
  expect(opened.last === 0 && opened.over <= 1, `the first one asks about no other, and does not scroll: ${JSON.stringify(opened)}`);
  await page.click('[data-market-save]');
  expect(/Nothing to save/.test(await page.locator('[data-market-read] [role="alert"]').innerText()), 'an empty read is not kept');
  await tap('phase', 'Accumulating'); await tap('levels', 'ATH'); await tap('levels', 'ATH');
  await page.fill('[data-market-zone="top"]', '24,100'); await page.fill('[data-market-zone="bottom"]', '24850');
  await page.setInputFiles('[data-market-file="daily"]', { name: 'd.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await page.click('[data-market-save]'); await page.waitForSelector('[data-market-now]');
  const card = await page.locator('[data-market-now]').innerText();
  expect(/Accumulating\s*day 1/.test(card) && /24,100 – 24,850/.test(card) && /ATH tapped/.test(card), `the read as written: ${card.replace(/\s+/g, ' ')}`);
  expect(await page.locator('[data-market-shot="daily"]').count() === 1, 'its chart');
  // From the reminder, on another screen.
  await page.goto(`${BASE}/dashboard`); await page.waitForTimeout(800);
  await page.evaluate(() => window.dispatchEvent(new Event('signature:market-open')));
  await page.waitForSelector('[data-market-last]'); await page.waitForTimeout(1000);
  await tap('outcome', 'Partly'); await tap('phase', 'Trending');
  await page.click('[data-market-save]'); await page.waitForSelector('[data-market-read]', { state: 'detached' });
  await page.goto(`${BASE}/study?tab=market`); await page.waitForSelector('[data-market-item]');
  expect(await page.locator('[data-market-outcome="partly"]').count() === 1, 'the one before says how it turned out');
  // The morning line: off, then on; the bias stays empty.
  const morning = async () => {
    await page.goto(`${BASE}/dashboard`); await page.waitForTimeout(800);
    await page.keyboard.press('m'); await page.waitForSelector('[data-checkin-columns]'); await page.waitForTimeout(600);
    return page.locator('[data-bigger-picture]').allInnerTexts();
  };
  expect((await morning()).length === 0, 'off unless turned on');
  await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('signature:preferences') ?? '{}'); localStorage.setItem('signature:preferences', JSON.stringify({ ...p, biggerPicture: true })); });
  expect((await morning())[0] === 'Bigger picture: trending, day 1', 'the line');
  expect((await (await page.request.get(`${BASE}/api/daily`)).json())?.bias_direction == null, 'no bias filled in');
  for (const r of (await (await page.request.get(`${BASE}/api/market-reads`)).json()).reads) await page.request.delete(`${BASE}/api/market-reads?id=${r.id}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Market read: last time’s words are at the foot, to carry on from; an answer taken off shrinks away', async () => {
  const { page, errors } = await open({ width: 1440, height: 860 }, { nav: 'top', glassStyle: 'liquid' });
  for (const explain of ['Building a base at the lows.', 'It left the base and kept the lows.']) {
    const f = await page.request.post(`${BASE}/api/market-reads`, { multipart: { data: JSON.stringify({ answers: { phase: 'Accumulating', explain } }) } });
    expect(f.ok(), 'saved');
  }
  await page.goto(`${BASE}/study?tab=market`); await page.waitForSelector('[data-market-item]');
  expect(/left the base/.test(await page.locator('[data-market-now] [data-market-said]').innerText()), 'the page shows the words');
  await page.click('[data-market-new]'); await page.waitForSelector('[data-market-words]'); await page.waitForTimeout(1200);
  const over = await page.evaluate(() => { let b = document.querySelector('[data-market-read]'); while (b && !/auto/.test(getComputedStyle(b).overflowY)) b = b.parentElement; return b ? b.scrollHeight - b.clientHeight : 0; });
  expect(over <= 1, `nothing to scroll: ${over}`);
  expect(!/weekly chart|daily chart/i.test(await page.locator('[data-market-read]').innerText()), 'the screenshots ask for no chart in particular');
  expect(/left the base/.test(await page.locator('[data-market-words-text]').innerText()), 'the last words first');
  await page.click('[data-market-older]');
  expect(/Building a base/.test(await page.locator('[data-market-words-text]').innerText()), 'then the ones before');
  await page.click('[data-market-carry]'); await page.waitForTimeout(200);
  await page.keyboard.type('Now it runs.');
  expect(await page.inputValue('[data-market-explain]') === 'Building a base at the lows.\n\nNow it runs.', 'carried on, the cursor after them');
  const sign = page.locator('[data-replay-group="signs"] button').first();
  await sign.click(); await page.waitForTimeout(600);
  // Asked of the animation itself: how many of its frames a machine draws is not the question.
  const gone = await sign.evaluate(async (b) => {
    const pill = b.querySelector('[data-pill]'); b.click();
    const fades = () => pill.getAnimations().some((a) => { const o = a.effect.getKeyframes().map((k) => Number(k.opacity)).filter((v) => !Number.isNaN(v)); return o.length > 1 && o[0] > 0.9 && o.at(-1) < 0.1; });
    let faded = false;
    for (let i = 0; i < 60 && b.contains(pill) && !faded; i += 1) { faded = fades(); if (!faded) await new Promise((r) => setTimeout(r, 4)); }
    return { pressed: b.getAttribute('aria-pressed'), there: b.contains(pill), faded };
  });
  expect(gone.pressed === 'false' && gone.there && gone.faded, `it fades on its way out: ${JSON.stringify(gone)}`);
  await page.waitForFunction(() => !document.querySelector('[data-replay-group="signs"] button [data-pill]'), null, { timeout: 8000 }).catch(() => {}); expect(await sign.locator('[data-pill]').count() === 0, 'and is gone');
  for (const r of (await (await page.request.get(`${BASE}/api/market-reads`)).json()).reads) await page.request.delete(`${BASE}/api/market-reads?id=${r.id}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Ribbon & Waves: a Plain from before is changed once; a Plain picked now is kept', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top', glassStyle: 'liquid' });
  await page.evaluate(() => { localStorage.removeItem('signature:wallpaper-both'); localStorage.setItem('signature:wallpaper', 'plain'); });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('canvas[data-wallpaper="both"][data-wallpaper-frame]', { timeout: 8000 });
  expect(/ribbon|waves/.test(await page.locator('canvas[data-wallpaper]').getAttribute('data-wallpaper-form')), 'one of the two is drawn');
  await page.locator('[aria-label="Settings"]').first().click();
  await page.click('[data-settings-cat="appearance"]');
  await page.click('[data-wallpaper-choice="plain"]');
  await page.goto(`${BASE}/dashboard`); await page.waitForTimeout(1200);
  expect(await page.locator('canvas[data-wallpaper]').count() === 0, 'plain is kept');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The Calendar opens once: the server draws the saved filter, and no day is asked for before it is tapped', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', dashWorld: 'real' });
  await page.goto(`${BASE}/dashboard`); await page.waitForTimeout(1200);
  const asked = [];
  page.on('request', (r) => { const u = new URL(r.url()); if ((u.pathname === '/calendar' || u.pathname === '/day') && (u.searchParams.has('account') || !asked.length) && !r.headers()['next-router-prefetch']) asked.push(u.pathname + u.search); else if (u.pathname === '/day' && u.searchParams.has('day')) asked.push('prefetch ' + u.search); });
  await page.click('[data-tab="/calendar"]');
  await page.waitForSelector('[data-cal-grid]'); await page.waitForTimeout(1500);
  expect(asked.length === 1, `one page: ${asked.join(' | ')}`);
  expect(/Real accounts/.test(await page.locator('[data-merged-header], header').allInnerTexts().then((t) => t.join(' ')) + await page.locator('body').innerText()), 'on the saved filter');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('One focus: Home names the costliest mistake, one press starts its 20 trades, and before stands against after once they are in', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', dashRow: [{ id: 'fix', size: 1 }, { id: 'recent', size: 2 }] });
  await page.evaluate(async () => { const c = await (await fetch('/api/focus')).json(); if (c.active) await fetch('/api/flaws', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'status', id: c.active.id, status: 'paused' }) }); });
  await page.goto(`${BASE}/dashboard`); await page.waitForSelector('[data-focus="pick"]');
  const named = await page.locator('[data-focus="pick"] > div').first().innerText();
  await page.click('[data-focus-go="start"]');
  await page.waitForSelector('[data-focus="running"] [data-focus-squares="0"]', { timeout: 8000 });
  expect((await page.locator('[data-focus="running"]').innerText()).includes(named), 'the one it named is the one worked on');
  expect(await page.locator('[data-focus-sides]').count() === 0, 'no before and after while the trades are not in');
  const running = await page.evaluate(() => fetch('/api/focus').then((r) => r.json()));
  expect(running.next?.key !== running.active.key, 'one at a time: the next is another');
  await page.evaluate((id) => fetch('/api/flaws', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'status', id, status: 'paused' }) }), running.active.id);
  // Twenty trades later (the counting itself: tests/focus-run).
  await page.route('**/api/focus', (r) => r.fulfill({ json: { ...running, active: { ...running.active, run: { squares: Array.from({ length: 20 }, (_, i) => i === 3), left: 0, before: { hits: 12, of: 30 }, after: { hits: 1, of: 20 }, verdict: 'less' } } } }));
  await page.goto(`${BASE}/dashboard`); await page.waitForSelector('[data-focus="less"]');
  expect(/40%[\s\S]*12 of 30[\s\S]*5%[\s\S]*1 of 20/.test(await page.locator('[data-focus-sides]').innerText()), 'before against after');
  expect(await page.locator('[data-focus-go="again"]').isVisible(), 'and what next is yours');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Executions: "Log it" opens New trade with the facts of the import, and only those', async () => {
  const { page, errors } = await open({ width: 1500, height: 950 }, { nav: 'top' });
  await page.goto(`${BASE}/executions`); await page.waitForSelector('[data-executions-page]');
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'fills.csv', mimeType: 'text/csv', buffer: Buffer.from('Fill Time,B/S,filledQty,avgPrice,Contract\n03/10/2026 09:45:00,Sell,2,21000,NQH6\n03/10/2026 09:50:00,Buy,2,20990,NQH6') });
  await page.waitForSelector('[data-preview="1"]');
  await page.locator('[data-preview] button', { hasText: 'Log it' }).click();
  await page.waitForSelector('[data-from-execution]', { timeout: 8000 });
  const said = await page.locator('[data-from-execution]').innerText();
  expect(/Short/.test(said) && /NQ/.test(said), `the import is named: ${said}`);
  // For that one form only.
  await page.goto(`${BASE}/new`); await page.waitForSelector('[data-sheet]'); await page.waitForTimeout(500);
  expect(await page.locator('[data-from-execution]').count() === 0, 'the next New trade is empty');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The week is one screen with three views on the same week; Playbook sits beside Strategies', async () => {
  for (const nav of ['top', 'side']) {
    const { page, errors } = await open({ width: 1360, height: 900 }, { nav });
    const week = '2026-03-09';
    await page.goto(`${BASE}/review/week?week=${week}`);
    for (const [label, path] of [['Trades', '/review'], ['Process', '/consistency'], ['Report', '/review/week']]) {
      await page.locator('[data-page-views]:visible a', { hasText: label }).click();
      await page.waitForURL((u) => u.pathname === path && u.searchParams.get('week') === week, { timeout: 8000 });
      await page.waitForFunction((l) => document.querySelector('[data-page-views] [aria-current="page"]')?.textContent === l, label, { timeout: 8000 });
      const over = await page.evaluate(() => { const v = [...document.querySelectorAll('[data-page-views]')].find((e) => e.offsetParent)?.getBoundingClientRect(); return !v || v.left < 0 || v.right > innerWidth; });
      expect(!over, `${nav} ${label}: the switch is on the screen`);
    }
    await page.goto(`${BASE}/strategy`);
    await page.locator('[data-page-views]:visible a', { hasText: 'Playbook' }).click();
    await page.waitForURL(/\/playbook/, { timeout: 8000 });
    await page.context().close();
    expect(!errors.length, errors.join(' | '));
  }
});

await check('First start of the day: Home never shows before the logo and the welcome; the lens then moves by itself between the results and the limits', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', __welcome: true });
  await page.addInitScript(() => {
    window.__bare = 0; window.__intro = false;
    const look = () => {
      const covered = document.documentElement.dataset.welcomeDue != null || document.querySelector('[data-welcome-intro], [data-daily-welcome]');
      if (document.body?.childElementCount && !covered) window.__bare += 1;
      if (document.querySelector('[data-welcome-intro="on"]')) window.__intro = true;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.evaluate(() => localStorage.removeItem('signature:welcome-day'));
  await page.goto(`${BASE}/dashboard`);
  await page.waitForSelector('[data-daily-welcome]', { timeout: 9000 });
  const start = await page.evaluate(() => ({ bare: window.__bare, intro: window.__intro }));
  expect(start.bare === 0 && start.intro, `Home bare for ${start.bare} frames, the logo ${start.intro ? 'played' : 'missing'}`);
  const at = (side) => page.waitForFunction((s) => document.querySelector(`[data-welcome-lens="${s}"]`) && Number(getComputedStyle(document.querySelector(`[data-welcome-side="${s}"]`)).opacity) > 0.95, side, { timeout: 9000 });
  await at('rich'); await at('risk');
  const s = await page.evaluate(() => {
    const box = (q) => document.querySelector(q).getBoundingClientRect(); const w = document.querySelector('[data-daily-welcome]');
    return { fits: w.scrollHeight <= innerHeight + 1, apart: box('[data-welcome-pane]').top - box('[data-welcome-word]').bottom, limits: document.querySelectorAll('[data-welcome-limits] > div').length, cover: document.documentElement.dataset.welcomeDue ?? null };
  });
  expect(s.fits && s.apart > 0 && s.limits >= 2 && s.cover === null, JSON.stringify(s));
  await at('rich');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('One shape for every choice: the tabs, the top-left switch and Analytics’ views have a 28px pill, 4px from the edge all round', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/analytics`); await page.waitForSelector('[data-hub-tabs] [data-pill]'); await page.waitForTimeout(1500);
  const off = await page.evaluate(() => [['[data-tab-capsule] > [data-strip-glass]', '[data-tab-capsule] [data-pill]'], ['[data-bar-switches] > [data-strip-glass]', '[data-bar-switches] [data-pill]'], ['[data-hub-tabs]', '[data-hub-tabs] [data-pill]']].flatMap(([t, p]) => {
    const T = document.querySelector(t).getBoundingClientRect(); const P = document.querySelector(p).getBoundingClientRect(); const n = [T.height, P.height, P.top - T.top, T.bottom - P.bottom].map((x) => Math.round(x * 10) / 10);
    return n.join() === '36,28,4,4' ? [] : [`${t} ${n}`];
  }));
  expect(!off.length, off.join(' | '));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Start trading: Home is asked for at once and the welcome parts to show it', async () => {
  const { page, errors } = await open({ width: 1500, height: 950 }, { nav: 'top', __welcome: true });
  await page.evaluate(() => localStorage.removeItem('signature:welcome-day'));
  await page.goto(`${BASE}/journal`);
  await page.waitForSelector('[data-welcome-trade]', { timeout: 9000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector('[data-welcome-trade]').click());
  await page.waitForSelector('[data-daily-welcome][data-leaving]');
  const parts = await page.evaluate(() => ({ ground: getComputedStyle(document.querySelector('[data-welcome-ground]')).animationName, ch: getComputedStyle(document.querySelector('[data-daily-welcome] [data-rr="ch"]')).animationName, sk: getComputedStyle(document.querySelector('[data-daily-welcome] [data-rr="sk"]')).animationName }));
  expect(parts.ground === 'welcome-part' && parts.ch === 'rr-up' && parts.sk === 'rr-down', JSON.stringify(parts));
  await page.waitForSelector('[data-daily-welcome]', { state: 'detached', timeout: 5000 });
  await page.waitForURL(/\/dashboard/, { timeout: 5000 });
  await page.waitForSelector('[data-dashboard]');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Replay: nothing covers the controls, the timeframes redraw the candles, and every drawing can be taken away', async () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-draw-'));
  const m1 = path.join(src, 'bars', 'usatechidxusd', 'm1', '2024');
  fs.mkdirSync(m1, { recursive: true });
  let p = 18000;
  for (let d = Date.parse('2024-02-04T00:00:00Z'); d <= Date.parse('2024-03-01T00:00:00Z'); d += 86400000) {
    const wd = new Date(d).getUTCDay();
    if (wd === 6) continue;
    const rows = ['t,o,h,l,c'];
    for (let i = 0; i < 1440; i++) {
      const t = d + i * 60000, h = i / 60;
      const c = (wd === 0 && h < 22) || (wd === 5 && h >= 21) || (h >= 21 && h < 22) ? p : +(p + ((i * 7919 + d / 60000) % 23) - 11).toFixed(2);
      rows.push(c === p ? `${t},${p},${p},${p},${p}` : `${t},${p},${Math.max(p, c) + 3},${Math.min(p, c) - 3},${c}`);
      p = c;
    }
    fs.writeFileSync(path.join(m1, `${new Date(d).toISOString().slice(0, 10)}.csv`), rows.join('\n') + '\n');
  }
  const { page, errors } = await open({ width: 1500, height: 900 }, { nav: 'top' });
  const id = await page.evaluate(async (folder) => {
    const post = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
    await post('/api/market-bars', { action: 'import', folder });
    const st = await (await fetch('/api/replay')).json();
    if (st.active) await post('/api/replay', { action: 'close', id: st.active.id, outcome: 'C' });
    const ov = await (await fetch('/api/replay-session')).json();
    if (ov.open) await post(`/api/replay-session/${ov.open.id}`, { action: 'end' });
    return (await post('/api/replay-session', { action: 'start' })).id;
  }, src);
  await page.goto(`${BASE}/replay`);
  await page.locator('[data-replay-resume]').first().click();
  await page.waitForSelector('[data-replay-builder]');
  await page.keyboard.press('c');
  await page.waitForSelector('[data-replay-reading]'); await page.waitForTimeout(900);
  // Nothing floats over the controls: each one is what a click on it reaches.
  const covered = () => page.evaluate(() => [...document.querySelectorAll('[data-replay-controls] button, [data-replay-tf] button')].filter((b) => { const r = b.getBoundingClientRect(); return [[4, r.height / 2], [r.width / 2, r.height / 2], [r.width - 4, r.height / 2]].some(([x, y]) => { const t = document.elementFromPoint(r.left + x, r.top + y); return !(t && (b.contains(t) || t.contains(b))) || r.right > innerWidth; }); }).map((b) => b.innerText));
  expect(!(await covered()).length, `covered: ${(await covered()).join(', ')}`);
  expect(/1 min/.test(await page.innerText('[data-replay-speed]')) && !/×/.test(await page.innerText('[data-replay-controls]')), 'the speed is in minutes');
  expect(/UTC/.test(await page.innerText('[data-replay-zone]')) && /New York/.test(await page.innerText('[data-replay-time]')), 'the clock is named');
  const look = () => page.evaluate(() => [...document.querySelectorAll('[data-replay-chart] canvas')].map((c) => c.toDataURL().length).join());
  const seen = new Set();
  for (const tf of ['1m', '15m', '1h', '4h', '5m']) { await page.click(`[data-replay-tf] [data-option="${tf}"]`); await page.waitForTimeout(500); expect(await page.getAttribute('[data-replay-tf]', 'data-replay-tf') === tf, tf); seen.add(await look()); }
  expect(seen.size === 5, `five different charts: ${seen.size}`);
  const saved = () => page.evaluate((id) => fetch('/api/replay-session/' + id).then((r) => r.json()).then((j) => j.session.drawings.length), id);
  const is = async (n, what) => { await page.waitForFunction(([id, n]) => fetch('/api/replay-session/' + id).then((r) => r.json()).then((j) => j.session.drawings.length === n), [id, n], { timeout: 4000 }).catch(() => {}); expect(await saved() === n, `${what}: ${await saved()} saved, not ${n}`); };
  const b = await page.locator('[data-replay-chart]').boundingBox();
  const at = (x, y) => [b.x + b.width * x, b.y + b.height * y];
  const line = async (y) => { await page.click('[data-replay-draw="line"]'); await page.mouse.move(...at(0.5, y)); await page.mouse.click(...at(0.5, y)); await page.waitForTimeout(250); };
  const boxIt = async (tool) => { await page.click(tool); await page.mouse.move(...at(0.3, 0.3)); await page.mouse.click(...at(0.3, 0.3)); await page.mouse.move(...at(0.42, 0.5), { steps: 4 }); await page.mouse.click(...at(0.42, 0.5)); await page.waitForTimeout(250); };
  await line(0.4); await is(1, 'a line');
  // Picked by a click, taken away by the button; a box by the Delete key; an FVG box with the right button.
  await page.mouse.click(...at(0.7, 0.4)); await page.waitForTimeout(200);
  await page.click('[data-replay-draw-delete]'); await is(0, 'Delete');
  await boxIt('[data-replay-draw="box"]'); await is(1, 'a box');
  await page.mouse.click(...at(0.36, 0.4)); await page.waitForTimeout(200); await page.keyboard.press('Delete'); await is(0, 'the Delete key');
  await boxIt('[data-replay-controls] button:has-text("FVG box")'); await is(1, 'an FVG box');
  await page.mouse.click(...at(0.36, 0.4), { button: 'right' }); await is(0, 'right-click');
  await line(0.35); await line(0.6); await is(2, 'two lines');
  await page.keyboard.press('Control+z'); await is(1, 'Ctrl+Z');
  // Half-way through a drawing, Esc drops it and nothing else.
  await page.click('[data-replay-draw="box"]'); await page.mouse.move(...at(0.2, 0.2)); await page.mouse.click(...at(0.2, 0.2)); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  await is(1, 'Esc'); expect(await page.locator('[data-replay-session]').count() === 1, 'still in the session');
  await page.click('[data-replay-draw-clear]'); await is(0, 'Clear all');
  await page.evaluate((id) => fetch(`/api/replay-session/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'end' }) }), id);
  await page.context().close();
  fs.rmSync(src, { recursive: true, force: true });
  expect(!errors.length, errors.join(' | '));
});

// Last on purpose: it answers today's check-in, which the checks above need still open.
await check('Morning check-in: an intention is a tap, readiness is a shape, both saved in the day and shown in Today; recent form is by the rules', async () => {
  const { page, errors } = await open({ width: 1440, height: 900 }, { nav: 'top', sidebar: 'everywhere' });
  const day = new Date().toLocaleDateString('en-CA');
  const before = await page.evaluate((d) => fetch(`/api/daily?day=${d}`).then((r) => r.json()).then((r) => r?.working_on ?? null).catch(() => null), day);
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(1500);
  await page.keyboard.press('m');
  await page.waitForSelector('[data-checkin-intentions]', { timeout: 8000 });
  const chip = page.locator('[data-checkin-intentions] button', { hasText: 'Stop after two losses' });
  if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click();
  // Readiness: a tap rates, the shape grows, another tap on the same clears it.
  const shape = () => page.locator('[data-readiness] [data-readiness-shape]').getAttribute('aria-label');
  for (const k of ['focus-4', 'calm-2', 'energy-3']) { const b = page.locator(`[data-readiness-set="${k}"]`); if (await b.getAttribute('aria-pressed') !== 'true') await b.click(); }
  await page.locator('[data-readiness-set="energy-3"]').click();
  expect(/focus 4\/5, calm 2\/5/.test(await shape()) && !/energy/.test(await shape()), `the shape says ${await shape()}`);
  await page.locator('button', { hasText: /Start the session|Update the morning/ }).click();
  await page.waitForFunction(() => /Stop after two losses/.test(document.querySelector('[data-today-intention]')?.textContent ?? ''), null, { timeout: 8000 });
  await page.waitForFunction(() => /focus 4\/5, calm 2\/5/.test(document.querySelector('[data-today-readiness]')?.textContent ?? ''), null, { timeout: 8000 });
  const form = await page.evaluate(() => { const n = document.querySelector('[data-recent-form]'); return n && { n: Number(n.dataset.recentForm), kept: n.querySelectorAll('[data-form="kept"]').length, broke: n.querySelectorAll('[data-form="broke"]').length, rows: new Set([...n.children].map((c) => Math.round(c.getBoundingClientRect().top))).size }; });
  expect(form && form.n > 0 && form.kept + form.broke === form.n && form.rows === 1, JSON.stringify(form));
  await page.evaluate(([d, w]) => fetch('/api/daily', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ day: d, working_on: w ?? '' }) }), [day, before]);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Escape straight after New trade closes it; a bar menu and an open trade close when you go to another screen', async () => {
  const { page, errors } = await open(undefined, { nav: 'top' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(1500);
  // Pressed before the window exists.
  await page.evaluate(() => [...document.querySelectorAll('[data-new-trade]')].find((e) => e.getBoundingClientRect().width).click());
  await page.keyboard.press('Escape');
  // It opens for a moment and leaves again: past that, it has to be gone and stay gone.
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => location.pathname === '/dashboard' && !document.querySelector('[data-capture-root]'), null, { timeout: 8000 });
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => location.pathname) === '/dashboard', 'New trade is closed and stays closed');
  // And it still opens after that.
  await page.keyboard.press('n');
  await page.waitForSelector('[data-capture-root] [data-sheet]', { timeout: 8000 });
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-capture-root]', { state: 'detached', timeout: 8000 });
  await page.locator('[data-bell]').click();
  await page.waitForSelector('[data-bell-menu]');
  await page.keyboard.press('4');
  await page.waitForSelector('[data-bell-menu]', { state: 'detached', timeout: 5000 });
  await page.keyboard.press('1');
  await page.waitForSelector('[data-library-search]', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(800);
  await page.keyboard.press('/');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => 'tradeOpen' in document.documentElement.dataset, null, { timeout: 8000 });
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('4');
  await page.waitForFunction(() => location.pathname === '/journal' && !('tradeOpen' in document.documentElement.dataset), null, { timeout: 8000 });
  await page.keyboard.press('1');
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => location.pathname === '/' && !('tradeOpen' in document.documentElement.dataset)), 'Trades comes back as the list');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Plan replay day: typing a date puts the calendar away, so one Escape closes the window', async () => {
  const { page, errors } = await open(undefined, { nav: 'top' });
  await page.goto(`${BASE}/dashboard`);
  await page.waitForTimeout(1200);
  await page.locator('[data-plan-replay-day]:visible').first().click();
  await page.waitForSelector('[data-replay-date]');
  await page.waitForTimeout(900);
  await page.locator('[data-replay-date]').click();
  await page.waitForTimeout(500);
  await page.keyboard.press('1');
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-replay-builder]', { state: 'detached', timeout: 5000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

/** Opens the check-in, asked again until the page listens: it is drawn before it does. */
const morningOpen = (page) => page.waitForFunction(() => {
  if (document.querySelector('[data-checkin-half]')) return true;
  if (performance.now() - (window.__asked ?? -2000) > 1500) { window.__asked = performance.now(); window.dispatchEvent(new CustomEvent('signature:checkin-open', { detail: 'morning' })); }
  return false;
}, null, { timeout: 30000 });

await check('A red release after your session is said in the morning check-in, and the day is not called nothing major', async () => {
  const { page, errors } = await open({ width: 1600, height: 950 }, { nav: 'top', glassStyle: 'liquid', checkInPopup: false });
  await page.route('**/api/daily?*', async (r) => { const res = await r.fetch(), j = await res.json(); await r.fulfill({ response: res, json: j && j.review ? { ...j, review: { ...j.review, news: null, news_note: '' } } : j }); });
  const news = (title) => ({ events: [], outside: [{ at: '2026-12-30T13:00', currency: 'USD', title, impact: 'High', all_day: false, forecast: null, previous: null, ny: 840, before: false }], answer: 'None', syncedAt: '2026-12-30T10:00', auto: true });
  for (const [title, answer] of [['FOMC Meeting Minutes', 'Medium'], ['Federal Funds Rate', 'High impact']]) {
    await page.unroute('**/api/news/session?*');
    await page.route('**/api/news/session?*', (r) => r.fulfill({ json: news(title) }));
    await page.goto(`${BASE}/dashboard`); await page.waitForSelector('[data-bar-eye]');
    await morningOpen(page);
    const line = page.locator('[data-news-outside]'); await line.waitFor({ timeout: 10000 });
    expect((await line.innerText()).trim() === `After your session: USD ${title}, 2:00 pm New York (13:00 your time)`, `said on its own line: ${await line.innerText()}`);
    const on = await page.locator('[role="radiogroup"][aria-label="News today"] [aria-checked="true"], [aria-label="News today"] [aria-pressed="true"]').allInnerTexts();
    expect(on.join() === answer, `${title}: ${on.join() || 'nothing'} is chosen`);
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Morning to Plan and back is one window: the tabs and the top edge stay where they are, and the glass goes to the new size', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid', checkInPopup: false });
  await page.goto(`${BASE}/dashboard`); await page.waitForSelector('[data-bar-eye]');
  await morningOpen(page);
  const rest = () => page.waitForFunction(() => !document.querySelector('[data-glass-drop]') && document.querySelectorAll('[data-checkin-half]').length === 1, null, { timeout: 15000 });
  await page.waitForTimeout(300); await rest();
  const look = () => page.evaluate(() => {
    const tabs = [...document.querySelectorAll('[data-checkin-tab]')], w = tabs[0].closest('[role="dialog"]').getBoundingClientRect();
    window.__tabs ??= tabs;
    return { same: tabs.every((t, i) => t === window.__tabs[i]), tabs: tabs.map((t) => { const r = t.getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round).join(); }).join(' '), top: Math.round(w.top), wide: Math.round(w.width), half: document.querySelector('[data-checkin-half]:not([aria-hidden])').dataset.checkinHalf };
  });
  const first = await look();
  let was = first;
  for (const t of ['chart', 'morning']) {
    // Asked of the flight itself, as the browser was given it: the glass sets off from the size it had, and nothing in it is squeezed.
    const flight = await page.evaluate(async (t) => {
      const panel = document.querySelector('[data-checkin-tab]').closest('[role="dialog"]');
      document.querySelector(`[data-checkin-tab="${t}"]`).click();
      for (const end = performance.now() + 10000; performance.now() < end;) {
        const a = panel.getAnimations().find((x) => x.id === 'lg-drop');
        if (a) return { from: a.effect.getKeyframes()[0].transform, halves: document.querySelectorAll('[data-checkin-half]').length };
        await new Promise((r) => requestAnimationFrame(r));
      }
      return null;
    }, t);
    expect(flight && /scale\((0\.[5-9]|1\.[1-9])/.test(flight.from) && flight.halves === 2, `${t}: it goes from the size it had, one half giving way to the other: ${JSON.stringify(flight)}`);
    await rest();
    const now = await look();
    expect(now.same && now.tabs === first.tabs && now.top === first.top && now.half === t && Math.abs(now.wide - was.wide) > 200, `${t}: ${JSON.stringify({ first, now })}`);
    was = now;
  }
  // There and back at once: the half it comes back to is there, not left faded out.
  await page.evaluate(async () => {
    const tab = (t) => document.querySelector(`[data-checkin-tab="${t}"]`).click();
    tab('chart');
    for (const end = performance.now() + 10000; performance.now() < end && !document.querySelector('[data-checkin-half="chart"]');) await new Promise((r) => setTimeout(r, 5));
    tab('morning');
  });
  const whole = () => page.waitForFunction(() => { const h = document.querySelectorAll('[data-checkin-half]'); return h.length === 1 && h[0].dataset.checkinHalf === 'morning' && getComputedStyle(h[0]).opacity === '1' && !h[0].getAnimations().length; }, null, { timeout: 10000 }).then(() => true, () => false);
  expect(await whole(), 'there and back at once: the morning is whole again');
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The title bar switches open into another screen’s shape: clear glass all the way, all that is new together, the eye carried along', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/study`); await page.waitForSelector('[data-tab-capsule] .lg'); await page.waitForTimeout(900);
  const go = (to) => page.evaluate(async (to) => {
    const strip = document.querySelector('[data-bar-switches]'), was = strip.offsetWidth, eye = strip.querySelector('[data-bar-eye]'), glass = strip.querySelector(':scope > [data-strip-glass]');
    const moves = () => strip.getAnimations({ subtree: true }).filter((a) => a.id === 'bar-group'), frame = () => new Promise((r) => requestAnimationFrame(r));
    document.querySelector(`[data-tab-capsule] a[href="${to}"]`).click();
    for (const end = performance.now() + 10000; performance.now() < end && !moves().length;) await frame();
    const groups = new Set(moves().map((a) => a.effect.target.closest('[data-bar-group]').dataset.barGroup)).size, together = new Set(moves().map((a) => a.effect.getTiming().delay)).size === 1;
    let frost = false, off = 0;
    // The eye stays at the strip's end, and the glass reaches as far as both.
    for (const end = performance.now() + 10000; performance.now() < end && moves().length;) {
      frost ||= 'lgSizing' in glass.dataset;
      const s = strip.getBoundingClientRect(); off = Math.max(off, s.right - eye.getBoundingClientRect().right, Math.abs(s.right - glass.getBoundingClientRect().right));
      await frame();
    }
    await new Promise((r) => setTimeout(r, 300));
    return { was, last: strip.offsetWidth, groups, together, frost, off: Math.round(off), cut: [...strip.querySelectorAll('[data-bar-group]')].filter((g) => getComputedStyle(g).overflowX !== 'visible').length };
  }, to);
  const home = await go('/dashboard');
  expect(home.last > home.was + 150 && home.groups === 2 && home.together && !home.frost && home.off <= 8 && !home.cut, `Study to Home: ${JSON.stringify(home)}`);
  await go('/analytics');
  const back = await go('/dashboard');
  expect(back.last > back.was && back.groups === 1 && !back.frost && back.off <= 8 && !back.cut, `Analytics to Home: ${JSON.stringify(back)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Strategies to Playbook: the switch stays in its place, its pill slides, the same tab stays lit, and + New setup is where + New strategy was', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/strategy`); await page.waitForSelector('[data-page-views] [data-pill]'); await page.waitForTimeout(900);
  const look = () => page.evaluate(() => {
    const at = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round).join(); }, v = document.querySelector('[data-page-views]');
    return { switch: at(v), title: at(document.querySelector('h1')).split(',').slice(0, 2).join(), tab: document.querySelector('[data-tab-capsule] [aria-current="page"]')?.getAttribute('href'), lit: v.querySelector('[aria-current="page"]').textContent, inside: v.querySelector('[aria-current="page"] [data-pill]') != null };
  });
  const first = await look();
  for (const [to, path] of [['Playbook', '/playbook'], ['Strategies', '/strategy']]) {
    const slid = await page.evaluate(async (to) => {
      [...document.querySelectorAll('[data-page-views] a')].find((a) => a.textContent === to).click();
      for (const end = performance.now() + 5000; performance.now() < end;) {
        if (document.querySelector('[data-page-views] [data-pill]')?.getAnimations().some((a) => a.id === 'pill')) return true;
        await new Promise((r) => requestAnimationFrame(r));
      }
      return false;
    }, to);
    expect(slid, `${to}: the pill slides`);
    await page.waitForURL((u) => u.pathname === path, { timeout: 8000 }); await page.waitForTimeout(900);
    const now = await look();
    expect(now.switch === first.switch && now.title === first.title && now.tab === '/strategy' && now.lit === to && now.inside, `${to}: ${JSON.stringify({ first, now })}`);
  }
  await page.goto(`${BASE}/playbook`); await page.click('[data-new-setup]');
  await page.locator('input[placeholder^="London sweep"]').waitFor({ timeout: 5000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('New trade over Trades: the title, the search and the list stay where they are the whole time, opening and closing', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/`); await page.waitForSelector('[data-library-search]:visible'); await page.waitForTimeout(900);
  const seen = await page.evaluate(async () => {
    const layer = document.querySelector('[data-board-layer]'), out = new Set();
    const note = () => out.add([layer.querySelector('h1'), layer.querySelector('[data-library-search]'), layer.querySelector('[data-library-bar]')].map((e) => { const r = e?.getBoundingClientRect(); return r ? `${Math.round(r.left)},${Math.round(r.top)}` : 'gone'; }).join(' '));
    const until = async (f, ms) => { for (const end = performance.now() + ms; performance.now() < end && !f();) { note(); await new Promise((r) => requestAnimationFrame(r)); } };
    const button = [...document.querySelectorAll('[data-new-trade]')].find((e) => e.offsetWidth);
    button.click();
    await until(() => document.querySelector('[data-sheet]:not([data-glass-drop])'), 10000); await until(() => false, 500);
    button.click();
    await until(() => !document.querySelector('[data-sheet]') && location.pathname === '/', 10000); await until(() => false, 300);
    return [...out];
  });
  expect(seen.length === 1 && !seen[0].includes('gone'), `one place for each: ${seen.join(' | ')}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('The bars are clear glass at every width: the tabs folding under New trade, the filter opening from the eye and folding back to it', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid' });
  await page.goto(`${BASE}/journal`);
  await page.waitForFunction(() => ['[data-tab-capsule]', '[data-bar-switches]'].every((q) => document.querySelector(`${q} > [data-strip-glass][data-lg-elastic]`)), null, { timeout: 15000 });
  await page.waitForTimeout(900);
  // Every size the bar has: its lens is that size in the same frame, and it bends. Asked of the size itself, so a slow machine only sees fewer of them.
  const go = (bar, press, done) => page.evaluate(async ([bar, press, done]) => {
    const glass = document.querySelector(`${bar} > [data-strip-glass]`), sizes = [], wrong = [];
    const filter = document.getElementById(glass.style.getPropertyValue('--lg-lens').match(/#(lg-\d+)/)[1]);
    const eye = document.querySelector('[data-bar-eye]'), off = () => Math.round(glass.getBoundingClientRect().right - eye.getBoundingClientRect().right);
    const ends = off();
    // Told of each size after the lens is (it was watching first), and before that frame is drawn.
    const seen = new ResizeObserver(() => {
      const w = glass.offsetWidth; sizes.push(w);
      if (!getComputedStyle(glass).backdropFilter.includes('url(')) wrong.push(`${w} frost`);
      if (Math.abs(Number(filter.getAttribute('width')) - w) > 0) wrong.push(`${w} lens ${filter.getAttribute('width')}`);
      if (bar === '[data-bar-switches]' && Math.abs(off() - ends) > 1) wrong.push(`${w} eye ${off()}`);
    });
    const first = glass.offsetWidth;
    seen.observe(glass);
    [...document.querySelectorAll(press)].find((e) => e.offsetWidth).click();
    const over = () => (done === 'group' ? !document.getAnimations().some((a) => a.id === 'bar-group') : !document.querySelector('[data-tab-capsule][data-bending]:not([data-folded])')) && glass.offsetWidth !== first;
    for (const end = performance.now() + 12000; performance.now() < end && !over();) await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => setTimeout(r, 800));
    seen.disconnect();
    return { first, last: glass.offsetWidth, between: new Set(sizes).size - 2, wrong: wrong.slice(0, 4), groups: document.querySelectorAll('[data-bar-group]').length };
  }, [bar, press, done]);
  const strip = '[data-bar-switches]';
  const home = await go(strip, '[data-tab="/dashboard"]', 'group');
  expect(home.last > home.first + 150 && home.between > 1 && !home.wrong.length && home.groups === 2, `opens from the eye: ${JSON.stringify(home)}`);
  const back = await go(strip, '[data-tab="/journal"]', 'group');
  expect(back.last === home.first && back.between > 1 && !back.wrong.length && back.groups === 0, `and back to it: ${JSON.stringify(back)}`);
  const fold = await go('[data-tab-capsule]', '[data-new-trade]', 'fold');
  expect(fold.last < fold.first - 60 && !fold.wrong.length, `the tabs under New trade: ${JSON.stringify(fold)}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Turned round half-way, the filter goes back from where it was; with less motion it is simply there', async () => {
  for (const reduceMotion of [false, true]) {
    const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid', reduceMotion });
    await page.goto(`${BASE}/journal`); await page.waitForSelector('[data-tab-capsule] .lg'); await page.waitForTimeout(900);
    const r = await page.evaluate(async () => {
      const strip = document.querySelector('[data-bar-switches]'), eye = strip.offsetWidth, tab = (t) => document.querySelector(`[data-tab="${t}"]`).click(), frame = () => new Promise((f) => requestAnimationFrame(f));
      tab('/dashboard');
      for (const end = performance.now() + 5000; performance.now() < end && strip.offsetWidth < eye + 60;) await frame();
      const turned = strip.offsetWidth, moved = strip.getAnimations({ subtree: true }).some((a) => a.id === 'bar-group');
      tab('/journal');
      let most = 0;
      for (const end = performance.now() + 8000; performance.now() < end && (strip.offsetWidth !== eye || document.querySelector('[data-bar-group]'));) { await frame(); most = Math.max(most, strip.offsetWidth); }
      return { eye, turned, moved, most, end: strip.offsetWidth, left: document.querySelectorAll('[data-bar-group]').length };
    });
    expect(r.end === r.eye && !r.left && r.moved === !reduceMotion, `reduceMotion ${reduceMotion}: ${JSON.stringify(r)}`);
    await page.context().close();
    expect(!errors.length, errors.join(' | '));
  }
});

await check('A tab pressed again before the next screen came calls the move off: the bar and the page are back at once', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid' });
  // The next screen takes its time, as on a slow disk.
  await page.route(/_rsc=/, async (r) => { await new Promise((f) => setTimeout(f, 2500)); await r.continue().catch(() => {}); });
  for (const [here, away] of [['/journal', '/dashboard'], ['/journal', '/']]) {
    await page.goto(`${BASE}${here}`); await page.waitForSelector('[data-tab-capsule] .lg'); await page.waitForTimeout(900);
    await page.evaluate((t) => document.querySelector(`[data-tab="${t}"]`).click(), away);
    await page.waitForFunction((t) => document.querySelector('[data-tab-on]').dataset.tab === t, away, { timeout: 2000 });
    await page.waitForTimeout(200);
    expect(new URL(page.url()).pathname === here, `${away} has not come yet`);
    await page.evaluate((t) => document.querySelector(`[data-tab="${t}"]`).click(), here);
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const page = document.querySelector('[data-titlebar-space]').nextElementSibling;
      const faded = [page, ...page.querySelectorAll('*')].flatMap((e) => e.getAnimations()).filter((a) => a.playState === 'finished' && a.effect.getTiming().fill === 'forwards' && a.effect.getKeyframes().at(-1).opacity === '0').length;
      return { lit: document.querySelector('[data-tab-on]').dataset.tab, faded, board: !!document.querySelector('[data-board-layer]:not([data-hidden])') };
    });
    expect(r.lit === here && !r.faded && !r.board, `${here}, off to ${away} and back: ${JSON.stringify(r)}`);
    await page.waitForTimeout(3200);
    expect(new URL(page.url()).pathname === here && await page.evaluate(() => document.querySelector('[data-tab-on]').dataset.tab) === here, `still on ${here} once ${away} has come`);
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Every switch on a page is the tabs’ own glass: one bar, one pill, and nothing drawn under the pill', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid' });
  for (const [u, sel] of [['/strategy', '[data-page-views]'], ['/study', '[data-study-tabs] [data-track]'], ['/analytics', '[data-hub-tabs]']]) {
    await page.goto(`${BASE}${u}`);
    await page.waitForSelector(`${sel} > [data-strip-glass][data-lg-elastic]`, { state: 'attached', timeout: 15000 });
    await page.waitForSelector(`${sel} [data-pill]`); await page.waitForTimeout(600);
    const r = await page.evaluate((sel) => {
      const bar = document.querySelector(sel), glass = bar.querySelector(':scope > [data-strip-glass]'), pill = bar.querySelector('[data-pill]'), tabs = document.querySelector('[data-tab-capsule]');
      const look = (g, p) => { const a = getComputedStyle(g), b = getComputedStyle(p); return [a.backgroundColor, a.boxShadow, a.borderRadius, g.offsetHeight, b.backgroundColor, b.boxShadow, p.offsetHeight].join(' / '); };
      const lit = getComputedStyle(pill.parentElement), g = getComputedStyle(bar);
      return { same: look(glass, pill) === look(tabs.querySelector(':scope > [data-strip-glass]'), tabs.querySelector('[data-pill]')), pills: bar.querySelectorAll('[data-pill]').length,
        under: [lit.boxShadow, lit.backgroundColor, g.boxShadow, g.backgroundColor].join(' '), bent: getComputedStyle(glass).backdropFilter.includes('url(') };
    }, sel);
    expect(r.same && r.bent && r.pills === 1 && r.under === 'none rgba(0, 0, 0, 0) none rgba(0, 0, 0, 0)', `${u}: ${JSON.stringify(r)}`);
  }
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Settings: nothing moves under the mouse, no two controls touch, and switches stand in columns', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid' });
  await page.locator('[aria-label="Settings"]:visible').first().click(); await page.waitForSelector('[data-settings-window]');
  // A page has arrived once its place, height and controls are the same three looks running (some fill in after a read).
  const still = () => page.waitForFunction(() => {
    const b = document.querySelector('[data-settings-body]'), now = [...b.children].map((e) => e.getBoundingClientRect().top).join() + '|' + b.scrollHeight + '|' + b.querySelectorAll('button, a, input').length;
    window.__same = window.__was === now ? (window.__same ?? 0) + 1 : 0; window.__was = now; return window.__same >= 3;
  }, null, { polling: 120 });
  const bad = [];
  for (const cat of await page.evaluate(() => [...document.querySelectorAll('[data-settings-cat]')].map((e) => e.dataset.settingsCat))) {
    await page.click(`[data-settings-cat="${cat}"]`); await page.waitForSelector(`[data-settings-body] > [data-swap="${cat}"]`); await still();
    bad.push(...await page.evaluate((cat) => {
      const out = [], name = (e) => `${cat}: ${(e.textContent.trim() || e.getAttribute('aria-label') || e.tagName).slice(0, 24)}`;
      const all = [...document.querySelectorAll('[data-settings-body] :is(button, a, input, [role=combobox])')].filter((e) => e.offsetWidth && e.type !== 'file' && !e.closest('[data-track]') && !e.parentElement.closest('button, a')).map((e) => ({ e, r: e.getBoundingClientRect() }));
      all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
        const over = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top), gap = Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right);
        if (over > 8 && gap < 2 && gap > -20) out.push(`${name(a.e)} touches ${name(b.e)}`);
      }));
      for (const g of document.querySelectorAll('[data-settings-body] .ui-switches')) {
        const lefts = new Set([...g.children].map((e) => Math.round(e.querySelector('.ui-track').getBoundingClientRect().left))), cols = getComputedStyle(g).gridTemplateColumns.split(' ').length;
        if (lefts.size > cols) out.push(`${cat}: ${lefts.size} places for switches in ${cols} columns`);
      }
      return out;
    }, cat));
    // The pointer on the first few of each kind: not a pixel.
    for (const kind of ['[role=switch]', '.ui-btn', '[data-track] button', '[role=combobox]']) {
      const el = page.locator(`[data-settings-body] ${kind}:visible`).first();
      if (!await el.count()) continue;
      await el.evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.mouse.move(3, 500); await page.waitForTimeout(60);
      const was = await el.boundingBox(); await page.mouse.move(was.x + was.width / 2, was.y + was.height / 2); await page.waitForTimeout(260);
      const now = await el.boundingBox();
      if (Math.abs(now.y - was.y) > 0.1 || Math.abs(now.x - was.x) > 0.1 || Math.abs(now.width - was.width) > 0.1) bad.push(`${cat} ${kind} moved ${was.y} → ${now.y}`);
    }
  }
  expect(!bad.length, bad.join(' · '));
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('A switch is a drop of the tabs’ glass: held it swells and turns clear, let go it crosses and frosts; with less motion it is simply over', async () => {
  for (const reduceMotion of [false, true]) {
    const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid', reduceMotion });
    await page.locator('[aria-label="Settings"]:visible').first().click(); await page.waitForSelector('[data-settings-window]');
    await page.click('[data-settings-cat="study"]'); await page.waitForTimeout(900);
    const sw = page.locator('[data-settings-body] [role=switch]').first(), at = await sw.boundingBox(), on = await sw.getAttribute('aria-checked');
    const knob = () => sw.evaluate((e) => { const k = e.querySelector('[data-pill="switch"]'), t = e.querySelector('.ui-track').getBoundingClientRect(), r = k.getBoundingClientRect(); return { clear: k.dataset.lgRest == null, side: r.left + r.width / 2 > t.left + t.width / 2, wide: r.width, moves: k.getAnimations().filter((a) => a.id === 'knob').length }; });
    const rest = await knob();
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2); await page.mouse.down();
    if (!reduceMotion) await page.waitForFunction(() => { const k = document.querySelector('[data-settings-body] [data-pill="switch"]'); return k.dataset.lgRest == null && k.getBoundingClientRect().width > 26; }, null, { timeout: 5000 });
    const held = await knob();
    await page.mouse.up();
    await page.waitForFunction((on) => { const e = document.querySelector('[data-settings-body] [role=switch]'), k = e.querySelector('[data-pill="switch"]'); return e.getAttribute('aria-checked') !== on && k.dataset.lgRest != null && !k.getAnimations().some((a) => a.id === 'knob'); }, on, { timeout: 6000 });
    const after = await knob();
    expect(!rest.clear && held.clear === !reduceMotion && after.side !== rest.side && Math.abs(after.wide - rest.wide) < 0.5, `reduceMotion ${reduceMotion}: ${JSON.stringify({ rest, held, after })}`);
    await sw.click(); // as it was
    await page.context().close();
    expect(!errors.length, errors.join(' | '));
  }
});

await check('Hold and drag: the glass follows the pointer along the tabs, a strip and a row of answers, and picks what it is let go over; Escape sends it home and a click is still a click', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { nav: 'top', glassStyle: 'liquid', dashWorld: 'all', dashAccounts: [] });
  // Kept over a full page load too.
  await page.addInitScript(() => window.addEventListener('dragstart', (e) => { if (!e.defaultPrevented) sessionStorage.setItem('native', `${sessionStorage.getItem('native') ?? ''} ${e.target.outerHTML?.slice(0, 120) ?? e.target.nodeName}`); }));
  await page.goto(`${BASE}/dashboard`); await page.waitForSelector('[data-tab-capsule] .lg'); await page.waitForTimeout(900);
  const mid = async (sel) => { const r = await page.locator(sel).first().boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const carry = async (from, to) => {
    const [x0, y0] = await mid(from), [x1, y1] = await mid(to);
    await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 8 });
    // Under the pointer (or as near as the row's end lets it), clear, and the one it is over is marked.
    await page.waitForFunction(([x, to]) => {
      const e = [...document.querySelectorAll('[data-pill]')].find((p) => /translate\(/.test(p.style.transform)); if (!e) return false;
      const r = e.getBoundingClientRect(), t = document.querySelector(to).getBoundingClientRect();
      return document.documentElement.dataset.pillHeld != null && e.dataset.lgRest == null && r.left <= x && r.right >= x && r.left < t.right && r.right > t.left && document.querySelector(to).dataset.underPill != null;
    }, [x1, to], { timeout: 6000 });
  };
  const landed = () => page.waitForFunction(() => document.documentElement.dataset.pillHeld == null && [...document.querySelectorAll('[data-pill][data-lg-sel]')].every((p) => !/translate\([1-9-]/.test(p.style.transform) && p.dataset.lgRest != null), null, { timeout: 8000 });
  // Escape first: nothing opens.
  await carry('[data-tab="/dashboard"]', '[data-tab="/journal"]');
  await page.keyboard.press('Escape'); await landed(); await page.mouse.move(900, 300, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(300);
  expect(new URL(page.url()).pathname === '/dashboard', 'Escape: still on Home');
  // A strip in the bar.
  await carry('[data-bar-world="all"]', '[data-bar-world="real"]'); await page.mouse.up(); await landed();
  expect(await page.locator('[data-bar-world="real"]').getAttribute('aria-pressed') === 'true', 'the strip took it');
  // The tabs.
  await carry('[data-tab="/dashboard"]', '[data-tab="/journal"]'); await page.mouse.up();
  await page.waitForFunction(() => location.pathname === '/journal', null, { timeout: 15000 }); await landed();
  await page.click('[data-tab="/calendar"]'); await page.waitForFunction(() => location.pathname === '/calendar', null, { timeout: 15000 });
  // A row of answers, and the names down the side of Settings.
  await page.locator('[aria-label="Settings"]:visible').first().click(); await page.waitForSelector('[data-settings-window]'); await page.waitForTimeout(900);
  await page.click('[data-settings-cat="study"]'); await page.waitForTimeout(900);
  const row = '[data-settings="study"] > div:first-child ', was = await page.locator(`${row}[aria-pressed="true"]`).getAttribute('data-option'), other = was === '30' ? '180' : '30';
  await carry(`${row}[data-option="${was}"]`, `${row}[data-option="${other}"]`); await page.mouse.up(); await landed();
  expect(await page.locator(`${row}[data-option="${other}"]`).getAttribute('aria-pressed') === 'true', 'the row took it');
  await page.click(`${row}[data-option="${was}"]`); await landed();
  await carry('[data-settings-cat="study"]', '[data-settings-cat="cockpit"]'); await page.mouse.up(); await landed();
  expect(await page.locator('[data-settings-cat="cockpit"]').getAttribute('aria-current') === 'true', 'the names took it');
  // New trade: its small rows are the same glass.
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('[data-settings-window]'), null, { timeout: 10000 });
  await page.locator('[data-new-trade]:visible').click(); await page.waitForSelector('[data-context="instrument"]'); await windowSettled(page); await page.waitForTimeout(600);
  const at = await page.locator('[data-context="instrument"] [aria-checked="true"]').getAttribute('data-option'), to = at === 'NAS100' ? 'NQ' : 'NAS100';
  await carry(`[data-context="instrument"] [data-option="${at}"]`, `[data-context="instrument"] [data-option="${to}"]`);
  expect(await page.locator(`[data-context="instrument"] [data-option="${at}"]`).evaluate((e) => getComputedStyle(e).boxShadow) === 'none', 'nothing stays behind where the glass was');
  await page.mouse.up(); await landed();
  expect(await page.locator(`[data-context="instrument"] [data-option="${to}"]`).getAttribute('aria-checked') === 'true', 'New trade took it');
  const native = await page.evaluate(() => sessionStorage.getItem('native'));
  expect(!native, `no link or picture was dragged: ${native}`);
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

await check('Settings: every page fits its window at a normal desktop size, down and across', async () => {
  const { page, errors } = await open({ width: 1870, height: 1000 });
  // Replay data with years of bars in it and gaps to report: its longest.
  await page.route('**/api/market-bars*', async (route) => {
    if (route.request().url().includes('day=')) { await route.continue(); return; }
    const res = await route.fetch(), j = await res.json();
    await route.fulfill({ response: res, json: route.request().url().includes('check=')
      ? { ...j, whole: 1650, expected: 1985, holidays: Array(61).fill('2024-12-25'), missing: Array(9).fill({ from: '2018-03-12', to: '2019-03-06', days: 259 }), short: Array(7).fill({ day: '2025-03-20', bars: 400, usual: 1380 }) }
      : { ...j, files: 2210, tradingDays: 1843, holidays: 61, bars: 2543210, padding: 310233, bad: 3, first: '2018-03-07', last: '2025-10-31', days: ['2018-03-07', '2024-05-06', ...(j.days ?? [])], years: ['2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025'].map((year) => ({ year, files: 251 })) } });
  });
  await page.goto(`${BASE}/dashboard`);
  // The widest of the system fonts a machine may draw it in: what fits in this one fits in Windows' own.
  await page.addStyleTag({ content: ":root { --font-sans: 'DejaVu Sans', Verdana, sans-serif !important; }" });
  await page.locator('[aria-label="Settings"]:visible').first().click(); await page.waitForSelector('[data-settings-window]'); await page.waitForTimeout(900);
  const over = [];
  for (const id of await page.locator('[data-settings-cat]').evaluateAll((l) => l.map((e) => e.dataset.settingsCat))) {
    await page.click(`[data-settings-cat="${id}"]`);
    await page.waitForFunction((id) => document.querySelector(`[data-settings-cat="${id}"]`)?.getAttribute('aria-current') === 'true', id);
    if (id === 'replay') await page.waitForSelector('[data-replay-missing]');
    await page.waitForTimeout(500);
    const o = await page.evaluate(() => { const e = document.querySelector('[data-settings-body]'); return [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]; });
    if (o[0] > 0 || o[1] > 0) over.push(`${id} ${o}`);
  }
  await page.context().close();
  expect(!over.length, `too long or too wide: ${over.join(' | ')}`);
  expect(!errors.length, errors.join(' | '));
});

await check('A row with one answer: the pill is held and dragged to another chip, which takes it, and a click still picks', async () => {
  const { page, errors } = await open({ width: 1870, height: 1017 }, { glassStyle: 'liquid' });
  await page.goto(`${BASE}/study?tab=lessons`);
  const all = page.getByRole('button', { name: 'All', exact: true }).and(page.locator('[data-groove] > button')), losses = page.getByRole('button', { name: 'Losses only' });
  await losses.waitFor(); await page.waitForTimeout(700);
  const a = await all.boundingBox(), z = await losses.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down(); await page.mouse.move(z.x + z.width / 2, z.y + z.height / 2, { steps: 8 });
  await page.waitForFunction(() => document.documentElement.dataset.pillHeld != null && document.querySelector('[data-under-pill]')?.textContent === 'Losses only', null, { timeout: 6000 });
  await page.mouse.up();
  await page.waitForFunction(() => document.documentElement.dataset.pillHeld == null && document.querySelector('[data-groove] > [aria-pressed="true"]:has([data-pill])')?.textContent === 'Losses only', null, { timeout: 6000 });
  await all.click();
  await page.waitForFunction(() => document.querySelector('[data-groove] > [aria-pressed="true"]:has([data-pill])')?.textContent === 'All', null, { timeout: 6000 });
  await page.context().close();
  expect(!errors.length, errors.join(' | '));
});

// A renamed check would quietly leave a part empty.
if (at !== PART_STARTS.length + 1) { failures.push('parts'); console.log('FAIL A check named in PART_STARTS is gone or renamed: update e2e/run.mjs'); }
await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
stop();
process.exit(failures.length ? 1 : 0);
