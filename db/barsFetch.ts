import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DATA_DIR } from '../lib/paths';
import { BARS_INSTRUMENT, dayOfFile } from '../lib/bars/bars';
import { fetchScript, windowsOpenArgs, type ShellKind } from '../lib/bars/fetchPlan';

/*
  Get bars (Settings → Replay data). Signature still downloads nothing (rule 10): this finds the trader's
  Signature source folder (where scripts/fetch-bars.mjs and its dukascopy-node live), and on request opens
  a visible terminal there running that script, which the trader can watch and close. The app only reads
  what the script wrote.
*/

const BARS = () => path.join(/* turbopackIgnore: true */ DATA_DIR, 'bars');
const SOURCE_FILE = () => path.join(BARS(), 'fetch-source.json');

export interface SourceCheck { folder: string; ok: boolean; problem: string | null }

/** Whether a folder can run the fetch: the script is there and `npm install` has been run. */
export function checkSource(folder: string): SourceCheck {
  const f = path.resolve(folder);
  if (!fs.existsSync(path.join(f, 'scripts', 'fetch-bars.mjs'))) return { folder: f, ok: false, problem: 'No scripts/fetch-bars.mjs here: choose the Signature source folder (the one with package.json).' };
  if (!fs.existsSync(path.join(f, 'node_modules', 'dukascopy-node', 'package.json'))) return { folder: f, ok: false, problem: 'The script is here but its tools are not: run npm install in this folder once.' };
  return { folder: f, ok: true, problem: null };
}

/** The source folder: the one chosen before, else the folder the app runs from when that is a source clone. */
export function fetchSource(): SourceCheck | null {
  try {
    const saved = JSON.parse(fs.readFileSync(SOURCE_FILE(), 'utf8')) as { folder?: unknown };
    if (typeof saved.folder === 'string' && saved.folder) return checkSource(saved.folder);
  } catch { /* none chosen */ }
  const here = checkSource(process.cwd());
  return here.ok ? here : null;
}

export function saveSource(folder: string): SourceCheck {
  const c = checkSource(folder);
  if (c.ok) {
    fs.mkdirSync(BARS(), { recursive: true });
    fs.writeFileSync(SOURCE_FILE(), JSON.stringify({ folder: c.folder }));
  }
  return c;
}

/** Days the fetch would skip: day files on disk, plus days the manifest has as fetched or empty (holidays). */
export function daysHere(): Set<string> {
  const root = path.join(BARS(), BARS_INSTRUMENT);
  const out = new Set<string>();
  try {
    const m = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')) as { days?: Record<string, unknown>; empty?: unknown[] };
    for (const d of Object.keys(m.days ?? {})) out.add(d);
    for (const d of m.empty ?? []) if (typeof d === 'string') out.add(d);
  } catch { /* no manifest yet */ }
  const m1 = path.join(root, 'm1');
  if (fs.existsSync(m1)) {
    for (const y of fs.readdirSync(m1)) {
      if (!/^\d{4}$/.test(y)) continue;
      for (const name of fs.readdirSync(path.join(m1, y))) { const d = dayOfFile(name); if (d) out.add(d); }
    }
  }
  return out;
}

export const shellFor = (platform: NodeJS.Platform): ShellKind => (platform === 'win32' ? 'powershell' : 'sh');
/** Whether this computer can open a terminal window for the fetch. */
export const canOpenTerminal = (platform: NodeJS.Platform = process.platform) => platform === 'win32' || platform === 'darwin';

/**
 * Writes the script beside the bars and opens it in a new, visible terminal: PowerShell on Windows,
 * Terminal on a Mac. The window belongs to the trader: it stays open when the fetch ends, and closing
 * it stops the fetch (a later run picks up where it left off).
 */
export async function openFetchTerminal(o: { from: string; to: string; source: string }): Promise<{ ok: true; script: string } | { ok: false; error: string }> {
  if (!canOpenTerminal()) return { ok: false, error: 'This computer has no terminal Signature knows how to open: copy the command instead.' };
  const win = process.platform === 'win32';
  const script = path.join(BARS(), win ? 'fetch-bars.ps1' : 'fetch-bars.command');
  try {
    fs.mkdirSync(BARS(), { recursive: true });
    fs.writeFileSync(script, (win ? '\ufeff' : '') + fetchScript({ ...o, dataDir: DATA_DIR, shell: win ? 'powershell' : 'sh' }));
    if (win) {
      // cmd /c start: the only way from here to a window you can see (lib/bars/fetchPlan windowsOpenArgs).
      const child = spawn(process.env.ComSpec || 'cmd.exe', [windowsOpenArgs(script)], { cwd: o.source, windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore' });
      // Only say it opened once it has: cmd started, then `start` exited cleanly (a bad path or a blocked
      // PowerShell makes it exit non-zero). Before, the button said "open" whatever happened.
      const code = await new Promise<number | string>((resolve) => {
        child.once('error', (e) => resolve(e.message));
        child.once('exit', (c) => resolve(c ?? 0));
        setTimeout(() => resolve(0), 4000);
      });
      if (code !== 0) return { ok: false, error: `PowerShell did not open (${typeof code === 'number' ? `cmd exited with ${code}` : code}). Use Save as .cmd and double-click it, or Copy command.` };
    } else {
      fs.chmodSync(script, 0o755);
      spawn('open', ['-a', 'Terminal', script], { detached: true, stdio: 'ignore' }).unref();
    }
    console.log(`[signature] fetch-bars: opened a terminal on ${script}`);
    return { ok: true, script };
  } catch (e) {
    return { ok: false, error: `Could not open a terminal: ${(e as Error).message}` };
  }
}
