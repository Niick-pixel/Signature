/**
 * The installed Windows app, opened and used like a person would: real mouse clicks sent by Windows itself, not by
 * the browser engine. That difference matters: a title-bar button under a drag region answers the engine's clicks
 * and ignores yours, so no browser test can see it.
 *
 *   node scripts/check-installed.mjs --exe "C:\\...\\Signature.exe" [--version 3.4.316] [--out shots]
 *
 * Runs on an empty journal in a temporary folder: never the real one. From source (Linux/macOS) it runs the same
 * steps with the engine's clicks: `--exe node_modules/electron/dist/electron --dev`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { _electron } from 'playwright';

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? null : process.argv[i + 1]; };
const dev = process.argv.includes('--dev');
const exe = arg('exe');
const out = path.resolve(arg('out') ?? 'installed-check');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-check-'));
const win = process.platform === 'win32';
fs.mkdirSync(out, { recursive: true });
if (!exe || !fs.existsSync(exe)) { console.error(`No app at ${exe}`); process.exit(1); }

let failed = 0;
const step = async (name, fn) => {
  const t = Date.now();
  try { const note = await fn(); console.log(`ok    ${name}${note ? `: ${note}` : ''} (${((Date.now() - t) / 1000).toFixed(1)} s)`); }
  catch (e) {
    failed += 1; await page?.screenshot({ path: path.join(out, `failed-${failed}.png`) }).catch(() => {});
    console.log(`FAIL  ${name}: ${String(e.message).split('\n')[0]}`); console.log(`::error::Installed app: ${name}: ${String(e.message).split('\n')[0]}`); }
};
const want = (ok, what) => { if (!ok) throw new Error(what); };

/** A click made by Windows at a point on the screen. */
const PS = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class M {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e); }';
  [void][M]::SetProcessDPIAware(); [void][M]::SetCursorPos($X, $Y); Start-Sleep -Milliseconds 250;
  [M]::mouse_event(2,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [M]::mouse_event(4,0,0,0,[UIntPtr]::Zero)`;

// The app's own window, not the Cockpit: that one opens by itself from 9:20 to 12:00 New York time, on the same address.
const launch = async () => {
  const app = await _electron.launch({ executablePath: exe, args: dev ? ['.', '--no-sandbox'] : [], env: { ...process.env, SIGNATURE_DATA_DIR: data }, timeout: 90_000 });
  const until = Date.now() + 90_000;
  for (;;) {
    const page = app.windows().find((w) => /^http:\/\/127\.0\.0\.1:\d+\/(?!cockpit)/.test(w.url()));
    if (page) { await page.waitForLoadState('domcontentloaded'); return { app, page }; }
    if (Date.now() > until) throw new Error('the main window never opened');
    await new Promise((r) => setTimeout(r, 300));
  }
};
const mainWindow = (app, fn, a) => app.evaluate(({ BrowserWindow, screen }, [src, x]) => {
  const w = BrowserWindow.getAllWindows().find((b) => /^http:\/\/127\.0\.0\.1:\d+\/(?!cockpit)/.test(b.webContents.getURL()));
  return new Function('w', 'screen', 'x', `return (${src})(w, screen, x)`)(w, screen, x);
}, [fn.toString(), a]);

let app, page; const errors = [];
const realClick = async (locator) => {
  const b = await locator.boundingBox(); want(b, 'the button is on the screen');
  if (!win) { await locator.click({ timeout: 8000 }); return; }
  // The page's pixels to the screen's: its zoom, the window's place, and the display's scale.
  const at = await mainWindow(app, (w, screen, p) => { const z = w.webContents.getZoomFactor(), c = w.getContentBounds(); return screen.dipToScreenPoint({ x: Math.round(c.x + p.x * z), y: Math.round(c.y + p.y * z) }); }, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', PS.replace('$X', String(Math.round(at.x))).replace('$Y', String(Math.round(at.y)))], { stdio: 'pipe' });
};
const settle = async () => {
  await page.evaluate(() => localStorage.setItem('signature:welcome-day', new Date().toLocaleDateString('en-CA')));
  await page.goto(new URL('/dashboard', page.url()).href); await page.waitForSelector('header.titlebar-drag');
  // A fresh copy greets you (What's new, the morning check-in): each is closed as you would, before the buttons are tried.
  await page.waitForTimeout(2500);
  await page.getByText('Skip today').click({ timeout: 1500 }).catch(() => {});
  for (let i = 0; i < 4 && await page.locator('[role="dialog"]:visible').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(1200); }
  want(!(await page.locator('[role="dialog"]:visible').count()), 'a window will not close with Escape');
};
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) }).catch(() => {});

await step('The app starts and shows its window', async () => {
  const t = Date.now();
  ({ app, page } = await launch());
  page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
  await page.waitForFunction(() => document.body.innerText.trim().length > 20, null, { timeout: 60_000 });
  await shot('1-first-start');
  return `first words after ${((Date.now() - t) / 1000).toFixed(1)} s`;
});
if (!page) process.exit(1);

if (arg('version')) await step('It is the version just released', async () => {
  const v = await app.evaluate(({ app: a }) => a.getVersion()); want(v === arg('version'), `says ${v}, released ${arg('version')}`);
});

await step('The journal is made in the folder it was given', async () => { want(fs.readdirSync(data).some((f) => /\.(db|sqlite)/.test(f)), `found ${fs.readdirSync(data).join(', ') || 'nothing'}`); });

await step('Every tab opens', async () => {
  await settle();
  for (const u of ['/dashboard', '/', '/analytics', '/calendar', '/journal', '/path', '/study', '/prop', '/strategy', '/replay']) {
    const r = await page.goto(new URL(u, page.url()).href); want(r?.ok(), `${u} answered ${r?.status()}`);
    await page.waitForSelector('header.titlebar-drag', { timeout: 20_000 });
  }
});

// Both layouts: the centred tab strip once lay over the switches and took their clicks; the side rail never did.
for (const nav of ['side', 'top']) await step(`The top-left switches answer ${win ? 'a real mouse' : 'a click'} (${nav === 'side' ? 'side rail' : 'top tabs'})`, async () => {
  await page.evaluate((n) => { const k = 'signature:preferences'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), nav: n })); }, nav);
  await settle(); await page.bringToFront();
  await mainWindow(app, (w) => { w.maximize(); w.show(); w.focus(); w.moveTop(); });
  await page.waitForTimeout(1200);
  const wide = await page.evaluate(() => innerWidth);
  want(wide >= 1280, `the window is ${wide} px wide: the full bar needs 1280`);
  const tabs = await page.locator('header.titlebar-drag [data-tab]:visible').count();
  want(nav === 'top' ? tabs > 3 : tabs === 0, `the ${nav} layout is on (${tabs} tabs in the bar)`);
  const missed = [];
  for (const [what, sel, attr] of [['Hide money', '[data-bar-eye]', 'aria-pressed'], ['R or dollars', '[data-bar-unit]', 'aria-label']]) {
    const b = page.locator(`${sel}:visible`).first(); if (!(await b.count())) continue;
    const before = await b.getAttribute(attr);
    await realClick(b); await page.waitForTimeout(900);
    if (await b.getAttribute(attr) === before) { missed.push(what); continue; }
    await realClick(b); await page.waitForTimeout(900);
    if (await b.getAttribute(attr) !== before) missed.push(`${what}, back again`);
  }
  await shot(`2-switches-${nav}`);
  want(!missed.length, `no answer from: ${missed.join(', ')} (${wide} px wide)`);
  return `${wide} px wide`;
});

await step('Minimised and brought back, the window keeps its size', async () => {
  const size = () => mainWindow(app, (w) => w.getBounds());
  const a = await size();
  await mainWindow(app, (w) => w.minimize()); await page.waitForTimeout(1200);
  await mainWindow(app, (w) => w.restore()); await page.waitForTimeout(1500);
  const b = await size();
  want(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} became ${JSON.stringify(b)}`);
});

await step('New trade opens from its button', async () => {
  await realClick(page.locator('[data-new-trade]:visible').first());
  await page.waitForSelector('[data-sheet]', { timeout: 15_000 }); await page.waitForTimeout(1500); await shot('3-new-trade');
});

await step('Closed and opened again, it starts from the same journal', async () => {
  await app.close();
  ({ app, page } = await launch());
  await page.waitForFunction(() => document.body.innerText.trim().length > 20, null, { timeout: 60_000 });
  await shot('4-second-start');
});

await step('No errors on the pages', async () => { want(!errors.length, [...new Set(errors)].slice(0, 3).join(' | ')); });
// Once it never came back from here, and the whole check was stopped at its limit without a word about why.
await step('It closes when it is told to', async () => {
  let late = 0;
  const closed = await Promise.race([app.close().then(() => true), new Promise((r) => { late = setTimeout(() => r(false), 20_000); })]);
  clearTimeout(late);
  if (!closed) app.process().kill();
  want(closed, 'still running 20 s after it was closed');
});
fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
console.log(failed ? `${failed} failed` : 'The installed app works.');
process.exit(failed ? 1 : 0);
