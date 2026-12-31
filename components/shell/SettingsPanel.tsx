'use client';
import { WelcomeLog } from './DailyWelcome';
import { GlassChoice } from './GlassChoice';
import { openWhatsNew } from './WhatsNew';
import { currentNote } from '@/lib/whatsNew';
import { GlassLevel } from '@/components/glass/GlassLevel';
import { WallpaperPicker } from '@/components/glass/WallpaperPicker';
import { LensPill } from '@/components/glass/LensPill';
import { nyToLocal } from '@/lib/localTime';

import { SwapIn } from '@/components/ui/Motion';
import { createPortal } from 'react-dom';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { press, spring, springSnappy, springSoft, exitQuick } from '@/lib/motion';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { SwitchGrid, TogglePill } from '@/components/ui/TogglePill';
import { BarInner } from '@/components/ui/BarButton';
import { RAIL_ROW, railRowStyle } from './railRow';
import { usePreferences } from './PreferencesProvider';
import { TEXT_SCALE, TEXT_SIZES, textSizeOf, type Preferences } from '@/lib/preferences';
import { ThemeGrid } from './ThemeGrid';
import { openThemeStudio } from './ThemeStudio';
import { useGlassDrop } from '@/components/glass/useGlassDrop';
import { DashboardSettings } from '@/components/settings/DashboardSettings';
import { TradeSettings } from '@/components/settings/TradeSettings';
import { RubricSettings } from '@/components/settings/RubricSettings';
import { PropSettings } from '@/components/settings/PropSettings';
import { AnalyticsSettings } from '@/components/settings/AnalyticsSettings';
import { NotificationSettings } from '@/components/settings/NotificationSettings';
import { StudySettings } from '@/components/settings/StudySettings';
import { PersonalSettings } from '@/components/settings/PersonalSettings';
import { ReplayDataSettings } from '@/components/settings/ReplayDataSettings';
import { PerformancePage } from '@/components/settings/PerformancePage';
import { PERF_CLICKS, perfPage, setPerfPage } from '@/lib/glass/perf';
import { openAccountWizard } from '@/components/accounts/AccountWizard';
import { navigate } from '@/lib/nav';
import { Help } from '@/components/ui/Help';
import { SETTINGS_TOGGLE, SHEET_OPEN } from './Shortcuts';
import Link from 'next/link';
import { useConfirm } from '@/components/ui/Confirm';

interface Info {
  dataDir: string;
  trades: number;
}


/** A group of settings: its name, and what it does behind a "?" — the controls carry the rest as hover titles. */
interface RestorePoint { source: 'local' | 'folder'; name: string; bytes: number; taken: string; sealed?: boolean }
interface BackupState {
  latest: { name: string; taken: string } | null; count: number;
  folder: string | null; folderLastOk: string | null; folderError: string | null; points: RestorePoint[];
  sealed?: boolean; integrity?: { at: string; ok: boolean; detail: string | null } | null;
}

/** How new charts are stored (db/shotCompress). Off unless you choose otherwise. */
function ChartStorage({ Section: S }: { Section: typeof Section }) {
  const [mode, setMode] = useState<'off' | 'lossless' | 'smaller' | null>(null);
  useEffect(() => { fetch('/api/screenshot-settings').then((r) => r.json()).then((j) => setMode(j.compress)).catch(() => {}); }, []);
  const choose = async (compress: 'off' | 'lossless' | 'smaller') => {
    setMode(compress);
    await fetch('/api/screenshot-settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ compress }) }).catch(() => {});
  };
  return (
    <S title="Chart storage"
      hint="How new charts are saved. As pasted keeps the file exactly. Lossless stores PNG/JPEG as lossless WebP — the same pixels, usually far smaller. Smaller uses WebP at quality 90 — looks the same, smaller still. A converted file is kept only when it saves space; charts already saved are never touched.">
      <div data-chart-storage>
        <Segmented value={mode} onChange={(v) => void choose(v)} options={['off', 'lossless', 'smaller'] as const}
          labelFor={(v) => ({ off: 'As pasted', lossless: 'Lossless', smaller: 'Smaller' } as Record<string, string>)[v]}
          titleFor={(v) => ({ off: 'Keep every chart exactly as pasted', lossless: 'Same pixels, smaller file (lossless WebP)', smaller: 'Looks the same, smallest file (WebP quality 90)' } as Record<string, string>)[v]} />
      </div>
    </S>
  );
}

function Section({ title, hint, children }: {
  title: string; hint?: string; children: React.ReactNode;
}) {
  return (
    <div className="mt-6">
      <div className="mb-2.5 flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>
        {title}{hint && <Help>{hint}</Help>}
      </div>
      {children}
    </div>
  );
}

/*
  One topic per category, in three groups. Every option the panel had is
  still here; what changed is where it lives — Updates, Export & import,
  Keyboard, Personalization and the morning used to share pages with
  things they had nothing to do with. The ids are kept (a page's Customize
  and the reminders open a category by id); "general" is Rules & path.
  `words` feed the search box, so a setting is found by what it is called.
*/
const CATEGORIES = [
  { id: 'general', group: 'Trading', label: 'Rules & path', hint: 'The path to funded, minimum confidence, when the day stops.', words: 'path steps commitments budget rules confidence stop losses limit' },
  { id: 'morning', group: 'Trading', label: 'Morning & prep', hint: 'The check-in before the session and the chart prep.', words: 'market read bigger picture higher time frame check-in checkin morning prep chart heatmap sleep bias news session plan open location reference' },
  { id: 'cockpit', group: 'Trading', label: 'Cockpit', hint: 'The small window above your charts during the session.', words: 'cockpit window session countdown clock nudges open automatically button title bar hide off' },
  { id: 'trades', group: 'Trading', label: 'Trades & import', hint: 'What the trade page shows, and executions from your broker.', words: 'trade page sections executions import csv fees broker' },
  { id: 'rubric', group: 'Trading', label: 'Rubric', hint: 'What New trade asks, and how it turns into a grade. Build your own.', words: 'rubric grade grading steps checklist strategy custom score gate signature build own share' },
  { id: 'prop', group: 'Trading', label: 'Prop firms', hint: 'The trading day, warnings, and where the prop hub shows.', words: 'prop eval funded drawdown tab hub warnings day' },
  { id: 'appearance', group: 'Screens', label: 'Appearance', hint: 'Theme, glass and the wallpaper.', words: 'glass liquid frosted solid blur theme dark light refraction wallpaper graphics' },
  { id: 'layout', group: 'Screens', label: 'Layout & welcome', hint: 'Where the tabs live, width, size, motion, the logo, and the daily welcome.', words: 'size text zoom fit screen motion animation logo watermark navigation tabs sidebar side rail left welcome splash greeting daily start' },
  { id: 'personal', group: 'Screens', label: 'Personalization', hint: 'Background, accent, type, saved looks, the quote of the day.', words: 'background photo video accent colour color font type looks quote' },
  { id: 'dashboard', group: 'Screens', label: 'Home & Today', hint: 'Which blocks show on Home, which accounts, and the Today panel.', words: 'home dashboard blocks cards today panel accounts phrases' },
  { id: 'analytics', group: 'Screens', label: 'Analytics', hint: 'How analytics read your trades, words and news.', words: 'analytics words emotions news reading theme dictionary breakeven win rate band' },
  { id: 'study', group: 'Screens', label: 'Study room', hint: 'Your timer, the daily range, the streak.', words: 'strategies strategy tab study timer cube streak flashcards focus hours' },
  { id: 'notifications', group: 'App', label: 'Notifications', hint: 'Reminders, sounds, quiet hours and timing.', words: 'notifications reminders sounds volume quiet hours bell' },
  { id: 'keys', group: 'App', label: 'Keyboard', hint: 'Single-key shortcuts for everything.', words: 'keyboard shortcuts keys hotkeys' },
  { id: 'data', group: 'App', label: 'Journal & data', hint: 'Where the journal lives, how charts are stored, backups.', words: 'folder journal data path move backup restore second copy chart storage compress webp onedrive' },
  { id: 'replay', group: 'App', label: 'Replay data', hint: 'Download 1-minute bars for the Replay, bring them in, and check them.', words: 'replay csv download bars candles fetch dukascopy nasdaq us tech 100 cfd 1-minute data import market' },
  { id: 'export', group: 'App', label: 'Export & import', hint: 'Take everything out, bring an export back in, the trash, reset.', words: 'export zip csv json import trash deleted reset defaults' },
  { id: 'updates', group: 'App', label: 'Updates', hint: 'The version you have, and new ones.', words: 'update version upgrade release install check' },
] as const;
type Category = (typeof CATEGORIES)[number]['id'] | 'performance';
/** Not listed until it is opened: seven clicks on the version, under Updates. */
const HIDDEN = { id: 'performance', group: 'App', label: 'Performance', hint: 'How smoothly this computer draws the app. Nothing here leaves it.', words: 'performance frames fps speed lag slow report' } as const;
const GROUPS = ['Trading', 'Screens', 'App'] as const;

export function SettingsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { prefs, update, reset } = usePreferences();
  const [q, setQ] = useState('');
  const [perf, setPerf] = useState(false);
  useEffect(() => { setPerf(perfPage()); }, [open]);
  const versionClicks = useRef({ n: 0, at: 0 });
  const clickVersion = (e: React.MouseEvent) => {
    const c = versionClicks.current;
    c.n = e.timeStamp - c.at < 1200 ? c.n + 1 : 1; c.at = e.timeStamp;
    if (c.n >= PERF_CLICKS) { c.n = 0; setPerfPage(true); setPerf(true); setCat('performance'); }
  };
  const listed = perf ? [...CATEGORIES, HIDDEN] : [...CATEGORIES];
  const shown = listed.filter((c) => !q.trim() || `${c.label} ${c.hint} ${c.words}`.toLowerCase().includes(q.trim().toLowerCase()));
  const [cat, setCat] = useState<Category>(() => {
    try { const v = window.sessionStorage.getItem('signature:settings-cat'); return (CATEGORIES.some((c) => c.id === v) || (v === 'performance' && perfPage()) ? v : 'general') as Category; } catch { return 'general'; }
  });
  useEffect(() => { try { window.sessionStorage.setItem('signature:settings-cat', cat); } catch { /* fine */ } }, [cat]);
  // A page's Customize opens its own category.
  useEffect(() => {
    const on = (e: Event) => { const c = (e as CustomEvent<{ cat?: string }>).detail?.cat; if (c && CATEGORIES.some((x) => x.id === c)) setCat(c as Category); };
    window.addEventListener(SETTINGS_TOGGLE, on);
    return () => window.removeEventListener(SETTINGS_TOGGLE, on);
  }, []);
  const [info, setInfo] = useState<Info | null>(null);
  const [copied, setCopied] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const [backup, setBackup] = useState<BackupState | null>(null);
  const confirm = useConfirm();
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // The second copy's password, typed here (the desktop app has no prompt); and one asked for a sealed backup.
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [askPw, setAskPw] = useState<{ point: RestorePoint; error: string } | null>(null);
  const [showPoints, setShowPoints] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [desktop, setDesktop] = useState(false);
  const [zoom, setZoom] = useState<DisplayWire | null>(null);

  // The zoom the window is drawn at, kept current as the window is resized.
  useEffect(() => {
    const d = window.signature?.display;
    if (!d) return;
    setDesktop(true);
    void d.state().then(setZoom).catch(() => {});
    return d.onChange(setZoom);
  }, []);
  // Desktop only: where the journal is, and updates.
  const [desk, setDesk] = useState<{ dataDir: string; mode: string; canMove: boolean; version: string } | null>(null);
  const [upd, setUpd] = useState<(UpdateState & { auto?: boolean }) | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [openMax, setOpenMax] = useState<boolean | null>(null);
  const [startup, setStartup] = useState<{ enabled: boolean; on: boolean; reason: string | null } | null>(null);

  useEffect(() => {
    if (!open || !window.signature?.getDataInfo) return;
    window.signature.getDataInfo().then(setDesk).catch(() => setDesk(null));
    window.signature.startup?.state().then(setStartup).catch(() => setStartup(null));
    window.signature.openMaximized?.state().then(setOpenMax).catch(() => setOpenMax(null));
    window.signature.updates.state().then(setUpd).catch(() => setUpd(null));
    return window.signature.updates.onChange((next) => setUpd((prev) => ({ ...prev, ...next })));
  }, [open]);

  async function moveJournal() {
    setMoveError(null);
    const r = await window.signature?.moveJournal();
    if (r && !r.ok && r.error) setMoveError(r.error);
  }

  const updateLine = (u: UpdateState) => ({
    unavailable: u.reason ?? 'Updates are not available here.',
    idle: 'Not checked yet this session.',
    checking: 'Checking…',
    current: `Up to date${u.checkedAt ? ` · checked ${new Date(u.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}.`,
    downloading: `Downloading ${u.next ?? 'the new version'}… ${u.percent ?? 0}%`,
    ready: `${u.next ?? 'A new version'} is ready — it installs when you close Signature, or restart now.${u.rechecking ? ' Checking for a newer one…' : u.error ? ` Could not check for a newer one: ${u.error}.` : u.checkedAt ? ` Newest there is, checked ${new Date(u.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : ''}`,
    error: `Could not check: ${u.error ?? 'unknown error'}.`,
  }[u.state]);

  async function backUpNow() {
    setBackingUp(true);
    try {
      const res = await fetch('/api/backup', { method: 'POST' });
      const j = await res.json();
      if (res.ok) { setBackup(j); setBackupMsg(null); } else setBackupMsg({ ok: false, text: j.error ?? 'Backup failed.' });
    } finally {
      setBackingUp(false);
    }
  }
  /** The second backup folder: the system picker in the desktop app, a typed path in a browser. */
  async function chooseBackupFolder() {
    const picked = window.signature?.pickFolder
      ? await window.signature.pickFolder('Where should Signature keep a second copy of your journal?')
      : window.prompt('Full path of a folder for the second copy (another drive is best):', backup?.folder ?? '');
    if (!picked) return;
    setBackingUp(true);
    try {
      const res = await fetch('/api/backup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'folder', folder: picked }) });
      const j = await res.json();
      if (res.ok) { setBackup(j); setBackupMsg({ ok: true, text: 'Saved — a full copy is there now, and one a day from here on.' }); }
      else setBackupMsg({ ok: false, text: j.error ?? 'That folder cannot be used.' });
    } finally { setBackingUp(false); }
  }

  /** The second copy's password: set, or (empty) removed. */
  async function savePassword(value: string | null) {
    setBackingUp(true);
    try {
      const res = await fetch('/api/backup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'password', password: value }) });
      const j = await res.json();
      if (res.ok) { setBackup(j); setPw(''); setPwOpen(false); setBackupMsg({ ok: true, text: value ? 'Password set — the zips in the second folder are sealed from now on.' : 'Password removed — later zips are not sealed.' }); }
      else setBackupMsg({ ok: false, text: j.error ?? 'Could not set the password.' });
    } finally { setBackingUp(false); }
  }
  async function checkNow() {
    setBackingUp(true);
    try { const res = await fetch('/api/backup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'integrity' }) }); if (res.ok) setBackup(await res.json()); }
    finally { setBackingUp(false); }
  }

  /**
   * Restore, after a preview: what the journal holds now beside the backup, and the trades only here now,
   * before anything is replaced. A sealed backup from another computer asks for its password first.
   */
  async function restorePoint(p: RestorePoint, password?: string) {
    const when = new Date(p.taken).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const post = (action: string) => fetch('/api/backup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, source: p.source, name: p.name, password }) });
    setBackingUp(true);
    let pv: { rows: Array<{ label: string; now: number; backup: number }>; lastTradeNow: string | null; lastTradeBackup: string | null; newerTrades: number };
    try {
      const res = await post('preview');
      const j = await res.json();
      if (!res.ok) {
        if (j.needsPassword) { setAskPw({ point: p, error: j.error }); return; }
        setBackupMsg({ ok: false, text: j.error ?? 'That backup could not be read.' }); return;
      }
      pv = j;
    } finally { setBackingUp(false); }
    setAskPw(null);
    const changes = pv.rows.filter((r) => r.now !== r.backup).map((r) => `${r.label}: ${r.now} now → ${r.backup}`);
    const lost = pv.newerTrades ? ` ${pv.newerTrades} trade${pv.newerTrades === 1 ? '' : 's'} logged since would be gone (the safety copy keeps them).` : '';
    if (!(await confirm({
      title: `Restore the backup from ${when}?`,
      body: `${changes.length ? `${changes.join(' · ')}.` : 'The backup holds the same counts as now.'}${lost} Last trade: ${pv.lastTradeBackup?.slice(0, 10) ?? '—'} in the backup, ${pv.lastTradeNow?.slice(0, 10) ?? '—'} now. A copy of the journal as it is right now is kept first, so this can be undone.`,
      action: 'Restore', danger: true,
    }))) return;
    setBackingUp(true);
    try {
      const res = await post('restore');
      const j = await res.json();
      if (!res.ok) { setBackupMsg({ ok: false, text: j.error ?? 'Restore failed.' }); return; }
      window.location.reload();
    } finally { setBackingUp(false); }
  }

  /**
   * Restores from an export. Idempotent on id, so importing the same file
   * twice is safe — which matters, because the obvious way to check a backup
   * worked is to import it again.
   */
  async function runImport(file: File) {
    setImporting(true);
    setImportResult(null);
    try {
      // The export's .zip (charts included) or its trades.json — the server tells them apart.
      const zip = /\.zip$/i.test(file.name);
      const res = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': zip ? 'application/zip' : 'application/json' },
        body: zip ? await file.arrayBuffer() : await file.text(),
      });
      const json = await res.json();
      setImportResult(res.ok
        ? `${json.imported} imported, ${json.skipped} already here${json.rejected?.length ? `, ${json.rejected.length} rejected` : ''}.`
        : (json.error ?? 'Import failed.'));
      if (res.ok && json.imported > 0) window.location.reload();
    } catch {
      setImportResult('Could not read that file.');
    } finally {
      setImporting(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    fetch('/api/settings').then((r) => r.json()).then(setInfo).catch(() => setInfo(null));
    fetch('/api/backup').then((r) => r.json()).then(setBackup).catch(() => setBackup(null));
  }, [open]);

  useEffect(() => {
    // Escape belongs to a dialog opened over Settings (the rubric editor, a question) first.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[data-over-settings]')) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const currentSize = textSizeOf(prefs.textScale);
  // With Liquid glass it opens as a drop out of what was pressed (the Settings button, a reminder, a page's
  // Customize) and closes back into it, as every window does (components/glass/useGlassDrop).
  const { attach: dropAttach, liquid: dropLiquid, exit: dropExit } = useGlassDrop(open, {});
  // Drawn into <body>: the bottom-left cluster is its own layer, and the window must sit above the Today panel.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: exitQuick }}
            transition={spring} onClick={onClose}
            className="fixed inset-0 z-[69]" data-scrim={dropLiquid ? 'glass' : ''}
            style={{ background: dropLiquid ? 'var(--lg-scrim)' : 'rgba(0,0,0,0.35)' }}
          />
          <motion.div
            ref={dropAttach}
            initial={dropLiquid ? false : { opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={dropLiquid ? dropExit : { opacity: 0, y: 8, scale: 0.98, transition: exitQuick }}
            transition={springSoft}
            role="dialog" aria-label="Settings" data-settings-window
            // With Liquid glass the window is one sheet of glass; the options are on a solid panel in it.
            data-liquid="" data-own-glass
            style={{ background: 'var(--bg-raised)', borderColor: 'var(--glass-stroke)', boxShadow: 'var(--shadow-panel)' }}
            className="fixed inset-0 z-[70] m-auto flex h-[min(56rem,92vh)] w-[min(76rem,95vw)] overflow-hidden rounded-[calc(28px*var(--rk))] border"
          >
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden" data-settings-panel style={{ background: 'var(--bg-raised)' }}>
            <nav data-drag-options="[data-settings-cat]" className="flex w-[13.5rem] shrink-0 flex-col gap-0.5 overflow-y-auto border-r p-3" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} aria-label="Settings categories">
              <h2 className="px-2.5 pb-2 pt-1 text-[15px] font-semibold tracking-tight">Settings</h2>
              {/* Find a setting by what it is called: "backup", "sound", "font"… Enter opens the first match. */}
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search settings" aria-label="Search settings" data-settings-search
                onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { setCat(shown[0].id); } if (e.key === 'Escape' && q) { e.stopPropagation(); setQ(''); } }}
                className="mb-2 w-full rounded-[calc(10px*var(--rk))] border px-2.5 py-1.5 text-[12px] outline-none"
                style={{ borderColor: 'var(--glass-stroke)', background: 'var(--bg-raised)', color: 'var(--text)' }} />
              {GROUPS.map((g) => {
                const items = shown.filter((c) => c.group === g);
                if (!items.length) return null;
                return (
                  <div key={g} className="mb-1.5">
                    <div className="px-2.5 pb-0.5 pt-1.5 text-[9.5px] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--text-faint)' }}>{g}</div>
                    {items.map((c) => (
                      <button key={c.id} type="button" onClick={() => setCat(c.id)} data-settings-cat={c.id} aria-current={cat === c.id}
                        className="relative block w-full rounded-[calc(10px*var(--rk))] px-2.5 py-1.5 text-left text-[12.5px] font-medium"
                        // Above its neighbours, so the pill travels over their labels and bends them going up as well as down:
                        // without it the rows after it in the list were drawn on top of it.
                        style={cat === c.id ? { color: 'var(--text)', fontWeight: 600, zIndex: 1 } : { color: 'var(--text-dim)' }}>
                        {/* The chosen category: a glass pill that slides to the next one (a lens with Liquid glass). */}
                        {cat === c.id && (
                          <LensPill id="settings-cat" drawn="window" className="rounded-[calc(10px*var(--rk))]" transition={springSnappy} />
                        )}
                        <span className="relative">{c.label}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
              {!shown.length && <p className="px-2.5 text-[11.5px]" style={{ color: 'var(--text-faint)' }}>Nothing called that.</p>}
            </nav>
            <div className="flex min-w-0 flex-1 flex-col" data-settings-options>
            <div className="flex items-center justify-between border-b px-6 py-3" style={{ borderColor: 'var(--glass-stroke)' }}>
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold">{listed.find((c) => c.id === cat)?.label}</h3>
                <p className="truncate text-[11.5px]" style={{ color: 'var(--text-faint)' }}>{listed.find((c) => c.id === cat)?.hint}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button onClick={onClose} title="Every setting saved the moment you changed it (Esc)">Done</Button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8 pt-1" data-settings-body>
        <SwapIn k={cat}>

            {cat === 'general' && (<>
            {startup && (
              <Section title="Start with Windows" hint="Signature opens when you sign in to Windows, so the morning check-in is waiting for you.">
                {startup.enabled ? (
                  <TogglePill checked={startup.on} label="Open Signature when I sign in"
                    onChange={async (on) => { const next = await window.signature?.startup?.set(on); if (next) setStartup(next); }}
                    hint="On by default in the installed app. Off, you open it yourself." />
                ) : (
                  <p className="text-[11.5px] leading-snug" style={{ color: 'var(--text-dim)' }} data-startup-unavailable>{startup.reason}</p>
                )}
              </Section>
            )}
            {openMax !== null && (
              <Section title="Window" hint="How the journal opens, from the Start menu or when Windows starts it.">
                <div data-open-maximized>
                  <TogglePill checked={openMax} label="Always open maximised"
                    onChange={async (on) => { const next = await window.signature?.openMaximized?.set(on); setOpenMax(next ?? on); }}
                    hint="On, it fills the screen every time. Off, it comes back at the size you left it." />
                </div>
              </Section>
            )}
            <Section title="Accounts" hint="A prop evaluation or funded account with its firm's rules, your own money, a demo or backtesting — one question at a time.">
              <Button opens="window" data-settings-add-account onClick={() => { onClose(); openAccountWizard(); }}>Add an account</Button>
            </Section>
            <Section title="Path" hint="The steps toward a funded account, their criteria, your commitments and the eval budget.">
              <Button data-settings-path onClick={() => { onClose(); navigate('/path?edit=1'); }}>Edit the path</Button>
            </Section>

            <Section title="Rules" hint="Confidence below the minimum is a no-trade. The day ends after this many losses unless that day's chart prep says otherwise.">
              <RulesSettings />
            </Section>

            </>)}
            {cat === 'appearance' && (<>

            <Section
              title="Theme"
              hint="Warm creams, cool grays and two darks. Each changes the surfaces, corners and headings, not only the colours."
            >
              <ThemeGrid compact cols={5} />
              <div className="mt-3 flex items-center gap-3">
                <Button opens="window" data-settings-studio onClick={() => { onClose(); openThemeStudio(); }}>Open the theme studio</Button>
                <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>Theme, accent, glass, type and size side by side, with a sample and your saved looks. Or press L.</span>
              </div>
            </Section>

            <Section
              title="Glass"
              hint="How the panels are drawn, over any theme. Liquid bends what is behind the controls at their rim, lets the light follow your pointer and lifts a card as you hover it. Classic keeps each theme as it was drawn. Solid is flat and opaque: the calmest, and the lightest for the computer."
            >
              <div className="set-fields !items-start">
                <GlassChoice value={prefs.glassStyle} onChange={(glassStyle) => update({ glassStyle })} />
                {prefs.glassStyle === 'liquid' && <GlassLevel onOpenLab={onClose} />}
              </div>
            </Section>
            {prefs.glassStyle === 'liquid' && <Section title="Wallpaper" hint="Moving slowly behind every screen; the cards take its colour."><WallpaperPicker /></Section>}


            </>)}
            {cat === 'dashboard' && (<>
            <DashboardSettings Section={Section} />
            </>)}
            {cat === 'trades' && (<>
            <TradeSettings Section={Section} />
            </>)}
            {cat === 'rubric' && (<>
            <RubricSettings Section={Section} />
            </>)}
            {cat === 'prop' && (<>
            <PropSettings Section={Section} />
            </>)}
            {cat === 'analytics' && (<>
            <AnalyticsSettings Section={Section} />
            </>)}
            {cat === 'study' && (<>
            <StudySettings Section={Section} />
            </>)}
            {cat === 'notifications' && (<>
            <NotificationSettings Section={Section} />
            </>)}
            {cat === 'personal' && (<>
            <PersonalSettings Section={Section} />

            </>)}
            {cat === 'cockpit' && (<>
            <Section title="Cockpit" hint="A small window above your charts during the session: the clock, the countdowns, today against your rules, nudges, and the plans a tap from a trade.">
              <SwitchGrid cols={2} data-cockpit-settings>
                <TogglePill checked={prefs.cockpitAuto} onChange={(cockpitAuto) => update({ cockpitAuto })}
                  label={`Open it at ${nyToLocal(560)}, ten minutes before the open`} hint="Once a trading day, in the desktop app. Off, it opens only when you click Cockpit." />
                <TogglePill checked={prefs.cockpitButton} onChange={(cockpitButton) => update({ cockpitButton, ...(cockpitButton ? {} : { cockpitAuto: false }) })}
                  label="Show the Cockpit button" hint="In the title bar and in Today's plan. Off (with the one above off too), the cockpit is turned off: it never opens and is never offered." />
              </SwitchGrid>
            </Section>
            </>)}
            {cat === 'morning' && (<>
            <Section
              title="Morning check-in"
              hint="Four questions before the session: sleep, state of mind, bias and news. It waits in the title bar (Morning check-in, or M). Switched on, it also opens by itself once on the first screen of a trading day — never while a trade is being written, never once the day has trades in it."
            >
              <SwitchGrid cols={2}>
              <TogglePill
                checked={prefs.checkInPopup}
                onChange={(checkInPopup) => update({ checkInPopup })}
                label="Open it by itself in the morning"
                hint="Off (the default): no pop-up — the title bar button is there when you want it."
              />
              <TogglePill
                checked={prefs.biggerPicture}
                onChange={(biggerPicture) => update({ biggerPicture })}
                label="Show the last market read"
                hint="One quiet line at the top, such as “Bigger picture: accumulating, day 12”, from Study → Market. It never fills in your bias."
              />
              </SwitchGrid>
            </Section>

            <Section
              title="Session plan"
              hint="The plan half of the check-in: the same plan builder as the backtest — the context, Scenario A and B, C — for today's live session. Taps only. Press P to go straight to it."
            >
              {/* What Premium / EQ / Discount means in both plan builders; stored on each plan. */}
              <div className="set-fields">
              <div data-open-ref-setting>
                <span className="mb-1.5 block text-[11px]" style={{ color: 'var(--text-faint)' }}>Open location reference range</span>
                <Segmented value={prefs.openRef} onChange={(openRef) => update({ openRef })} options={['pd', 'overnight', '4h'] as const}
                  labelFor={(v) => (v === 'pd' ? "Previous day's range" : v === 'overnight' ? 'Overnight range' : '4H dealing range')} />
              </div>
              <label className="block">
                <span className="mb-1.5 block text-[11px]" style={{ color: 'var(--text-faint)' }}>Order-book heatmap link</span>
                <input
                  value={prefs.heatmapUrl}
                  onChange={(e) => update({ heatmapUrl: e.target.value.trim() })}
                  placeholder="https://…"
                  spellCheck={false}
                  aria-label="Order-book heatmap link"
                  className="w-full rounded-[calc(14px*var(--rk))] border px-3 py-2 text-[12px] outline-none"
                  style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text)' }}
                />
              </label>
              </div>
            </Section>

            </>)}
            {cat === 'keys' && (<>
            <Section
              title="Keyboard"
              hint="Single keys move you around: N new trade, M the morning, 0 the Dashboard, 1–7 the tabs, J and K through the board's trades."
            >
              <Button opens="window" title="Lists every keyboard shortcut in the app — or press ? anywhere" onClick={() => { onClose(); window.dispatchEvent(new Event(SHEET_OPEN)); }}>
                Show every shortcut <span className="ml-1.5 opacity-60">?</span>
              </Button>
            </Section>

            </>)}
            {cat === 'layout' && (<>
            <div className="set-fields items-start">
            <Section
              title="Navigation"
              hint="Where the tabs live. The top bar is a glass capsule: the tab you are on says its name, the rest are icons. The side rail frees the height of the title bar for boards that fit the window; labels make it wider."
            >
              <div className="flex flex-wrap items-center gap-3" data-nav-setting>
                <Segmented value={prefs.nav} onChange={(nav) => update({ nav })} options={['side', 'top'] as const}
                  labelFor={(v) => (v === 'top' ? 'Top bar' : 'Side rail')} />
                {prefs.nav === 'side' && (
                  <TogglePill checked={prefs.railLabels} onChange={(railLabels) => update({ railLabels })} label="Show labels" hint="Off: icons only, the name on hover." />
                )}
              </div>
            </Section>

            <Section
              title="Page width"
              hint="Full width runs every page to the window's edges, the cards and charts growing with it. Centred keeps the older column in the middle, with margins either side on a wide screen."
            >
              <div data-width-setting>
                <Segmented value={prefs.pageWidth} onChange={(pageWidth) => update({ pageWidth })} options={['full', 'centred'] as const}
                  labelFor={(v) => (v === 'full' ? 'Full width' : 'Centred')} />
              </div>
            </Section>
            </div>

            <Section
              title="Size"
              hint={desktop
                ? 'Fit to screen scales the whole app with the window — larger on a 1440p monitor, tighter on a laptop. Text size adjusts on top. Ctrl = and Ctrl − step it too.'
                : 'Scales every bit of text in the app.'}
            >
              {desktop && (
                <div className="mb-2.5 flex items-center gap-3">
                  <TogglePill
                    checked={prefs.fitScreen}
                    onChange={(fitScreen) => update({ fitScreen })}
                    label="Fit to screen"
                    hint="Scale the whole interface with the size of the window."
                  />
                  {zoom && (
                    <span data-zoom className="text-[11px] tabular-nums leading-snug" style={{ color: 'var(--text-faint)' }}
                      title="The scale this window is drawn at: fitting × text size">
                      {Math.round(zoom.zoom * 100)}% in this window
                      {prefs.fitScreen && zoom.fit !== 1 && <><br />{Math.round(zoom.fit * 100)}% from its size</>}
                    </span>
                  )}
                </div>
              )}
              <Segmented
                value={currentSize}
                onChange={(size) => update({ textScale: TEXT_SCALE[size] })}
                options={TEXT_SIZES}
                titleFor={(size) => ({
                  small: 'Smaller text everywhere — fits the most on screen',
                  normal: 'The default',
                  large: 'Larger text everywhere — easier on a big monitor',
                  huge: 'Largest text everywhere',
                } as Record<string, string>)[size] ?? size}
              />
            </Section>
            <div className="set-fields">
            <Section
              title="Motion"
              hint="Turn this on if the animations are distracting or the app feels heavy on your machine."
            >
              <TogglePill
                checked={prefs.reduceMotion}
                onChange={(reduceMotion) => update({ reduceMotion })}
                label="Reduce motion"
                hint="Turns off the spring animations."
              />
            </Section>
            <Section title="Logo" hint="The Signature mark, large and faint, at the centre of every screen — behind all the data.">
              <TogglePill
                checked={prefs.watermark}
                onChange={(watermark) => update({ watermark })}
                label="Logo behind the screens"
                hint="Off for a completely plain background."
              />
            </Section>
            </div>

            <Section title="Daily welcome" hint="Once a day, the first time Signature is the window in use: your P&L counting up from zero, the month and week, the last 30 days drawn, and Start trading or Start journaling.">
              <div className="flex flex-wrap items-center gap-2" data-welcome-setting>
                <TogglePill checked={prefs.dailyWelcome} onChange={(dailyWelcome) => update({ dailyWelcome })} label="Welcome me once a day" hint="Off, the app opens straight on your screen." />
                <Button onClick={() => { try { window.localStorage.removeItem('signature:welcome-day'); } catch { /* fine */ } window.location.reload(); }}>Show it again now</Button>
              </div>
              <div className="set-fields mt-3">
                <div className="text-[12px]" style={{ color: 'var(--text-dim)' }}>
                  <span className="mb-1.5 block">Behind your figures, with RICH / RISK</span>
                  <Segmented<Preferences['welcomeStyle']> radio="Welcome style" value={prefs.welcomeStyle} onChange={(welcomeStyle) => update({ welcomeStyle })} options={['lens', 'still']}
                    labelFor={(v) => (v === 'lens' ? 'Moving lens' : 'Still')} titleFor={(v) => (v === 'lens' ? 'A glass lens moves between RICH and RISK by itself: your results, then your limits' : 'The word at rest, your results only')} />
                </div>
                <label className="text-[12px]" style={{ color: 'var(--text-dim)' }}>
                  <span className="mb-1.5 block">The line under the logo as it opens</span>
                  <input value={prefs.welcomeSlogan} maxLength={80} onChange={(e) => update({ welcomeSlogan: e.target.value })} placeholder="Empty: the logo alone" data-welcome-slogan
                    className="h-10 w-full border px-3 text-[12px] outline-none" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text)' }} />
                </label>
              </div>
              <WelcomeLog />
            </Section>

            </>)}
            {cat === 'data' && (<>
            <Section title="Journal folder" hint={`Back up this one folder and you have everything: the database and every screenshot.${desk?.mode === 'portable' ? ' Portable version: it sits beside Signature.exe.' : ''}`}>
              <p className="break-all rounded-[calc(14px*var(--rk))] p-2.5 text-[11px] leading-relaxed"
                style={{ background: 'var(--glass-fill)', border: '1px solid var(--glass-stroke)' }}>
                {info?.dataDir ?? 'Loading…'}
              </p>
              {info && <p className="mt-1.5 text-[11px]" style={{ color: 'var(--text-faint)' }}>{info.trades} trade{info.trades === 1 ? '' : 's'}</p>}
              {/* A journal inside a synced folder: the sync client can hold the database or a chart while
                  it uploads (or fetch a chart it freed from disk), which shows up as pauses in the app. */}
              {info?.dataDir && /onedrive|dropbox|google drive|icloud/i.test(info.dataDir) && (
                <p data-synced-folder className="mt-2 rounded-[calc(10px*var(--rk))] px-3 py-2 text-[11.5px] leading-snug"
                  style={{ color: 'rgb(var(--amber))', background: 'rgb(var(--amber) / 0.08)', border: '1px solid rgb(var(--amber) / 0.3)' }}>
                  This folder is inside {/onedrive/i.test(info.dataDir) ? 'OneDrive' : 'a synced folder'}. While it syncs it can hold the database or a chart for a moment, which shows up as pauses. Faster and safer: move the journal to a plain folder (Move journal…), and choose the synced folder as the second copy under Backups.
                </p>
              )}
              {/* What acts on the folder sits with it. */}
              <div className="mt-2.5 flex flex-wrap gap-2">
                {typeof window !== 'undefined' && window.signature?.isDesktop && (
                  <Button title="Opens the folder above in your file manager — the database and every screenshot are in there"
                    onClick={() => window.signature?.openDataFolder()}>Open folder</Button>
                )}
                <Button title="Copies the folder path above to the clipboard"
                  onClick={async () => {
                    if (!info?.dataDir) return;
                    try {
                      await navigator.clipboard.writeText(info.dataDir);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1600);
                    } catch { /* clipboard blocked; the path is on screen anyway */ }
                  }}>{copied ? 'Copied' : 'Copy path'}</Button>
                {desk?.canMove && (
                  <Button onClick={moveJournal}
                    title="Copies your journal to a folder you choose — or switches to a journal already there — and restarts on it. The current folder is left as it is.">
                    Move journal…
                  </Button>
                )}
              </div>
              {moveError && <p className="mt-2 text-[11px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{moveError}</p>}
            </Section>

            <ChartStorage Section={Section} />

            <Section
              title="Backups"
              hint="A copy is taken every day, and the newest 30 are kept in the backups folder beside the journal. For a copy that survives a dead disk, add a second folder — another drive or a synced folder: it gets a full zip a day, charts included, newest 14 kept."
            >
              <div className="flex items-center justify-between gap-3">
                <p data-last-backup className="text-[11.5px]" style={{ color: 'var(--text-dim)' }}>
                  {backup?.latest
                    ? <>Last backup {new Date(backup.latest.taken).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                      <span style={{ color: 'var(--text-faint)' }}> · {backup.count} kept</span></>
                    : 'No backup yet.'}
                </p>
                <Button onClick={backUpNow} disabled={backingUp}
                  title="Takes a copy of the journal right now (and a zip to the second folder, if set)">
                  {backingUp ? 'Working…' : 'Back up now'}
                </Button>
              </div>

              <div className="mt-3 flex items-center justify-between gap-3" data-backup-folder>
                <p className="min-w-0 text-[11.5px]" style={{ color: 'var(--text-dim)' }}>
                  <span className="font-medium" style={{ color: 'var(--text)' }}>Second copy</span>{' · '}
                  {backup?.folder
                    ? <><span className="break-all">{backup.folder}</span>
                      <span style={{ color: 'var(--text-faint)' }}>{backup.folderLastOk ? ` · last zip ${new Date(backup.folderLastOk).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}</span></>
                    : <span style={{ color: 'rgb(var(--amber))' }}>not set — your only copies are on the same disk</span>}
                </p>
                <Button onClick={chooseBackupFolder} disabled={backingUp} title="Pick a folder on another drive, or one your cloud app syncs">
                  {backup?.folder ? 'Change…' : 'Choose folder…'}
                </Button>
              </div>
              {backup?.folderError && (
                <p className="mt-1.5 text-[11px]" style={{ color: 'rgb(var(--outcome-loss))' }} data-backup-error>Last zip failed: {backup.folderError}</p>
              )}
              {backup?.folder && (
                <div className="mt-3" data-backup-password={backup.sealed ? 'on' : 'off'}>
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 text-[11.5px]" style={{ color: 'var(--text-dim)' }}>
                      <span className="font-medium" style={{ color: 'var(--text)' }}>Password</span>{' · '}
                      {backup.sealed ? 'on — the zips in the second folder are sealed (AES-256); this computer keeps the key, another one needs the password'
                        : 'off — anyone with the second folder can open the zips'}
                    </p>
                    <div className="flex shrink-0 gap-1.5">
                      {backup.sealed && <Button onClick={() => void savePassword(null)} disabled={backingUp} title="Later zips are not sealed; the sealed ones stay sealed">Remove</Button>}
                      <Button onClick={() => setPwOpen((v) => !v)} disabled={backingUp}>{backup.sealed ? 'Change…' : 'Set password…'}</Button>
                    </div>
                  </div>
                  {pwOpen && (
                    <form className="mt-2 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void savePassword(pw); }}>
                      <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="At least 8 characters — keep it somewhere safe" autoFocus data-backup-password-input
                        className="min-w-0 flex-1 rounded-[calc(14px*var(--rk))] border bg-transparent px-3 py-1.5 text-[12px] outline-none" style={{ borderColor: 'var(--glass-stroke)' }} />
                      <Button type="submit" disabled={backingUp || pw.length < 8}>Save</Button>
                    </form>
                  )}
                </div>
              )}
              <div className="mt-3 flex items-center justify-between gap-3" data-integrity={backup?.integrity ? (backup.integrity.ok ? 'ok' : 'bad') : 'never'}>
                <p className="min-w-0 text-[11.5px]" style={{ color: 'var(--text-dim)' }}>
                  <span className="font-medium" style={{ color: 'var(--text)' }}>Journal check</span>{' · '}
                  {!backup?.integrity ? 'not run yet — it runs once a week by itself'
                    : backup.integrity.ok ? <>sound <span style={{ color: 'var(--text-faint)' }}>· checked {new Date(backup.integrity.at).toLocaleDateString(undefined, { dateStyle: 'medium' })}, again weekly</span></>
                      : <span style={{ color: 'rgb(var(--outcome-loss))' }}>problems found: {backup.integrity.detail} — restore the newest backup from before {new Date(backup.integrity.at).toLocaleDateString()}</span>}
                </p>
                <Button onClick={() => void checkNow()} disabled={backingUp} title="SQLite's own check of the journal file">Check now</Button>
              </div>
              {askPw && (
                <form className="mt-2 rounded-[calc(14px*var(--rk))] border px-3 py-2" style={{ borderColor: 'rgb(var(--amber) / 0.45)' }} data-restore-password
                  onSubmit={(e) => { e.preventDefault(); const v = (e.currentTarget.elements.namedItem('pw') as HTMLInputElement).value; void restorePoint(askPw.point, v); }}>
                  <p className="text-[11.5px]" style={{ color: 'rgb(var(--amber))' }}>{askPw.error}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input name="pw" type="password" autoFocus placeholder="The backup's password" className="min-w-0 flex-1 rounded-[calc(14px*var(--rk))] border bg-transparent px-3 py-1.5 text-[12px] outline-none" style={{ borderColor: 'var(--glass-stroke)' }} />
                    <Button type="submit" disabled={backingUp}>Open</Button>
                    <Button onClick={() => setAskPw(null)}>Cancel</Button>
                  </div>
                </form>
              )}
              {backupMsg && (
                <p className="mt-1.5 text-[11px]" style={{ color: backupMsg.ok ? 'rgb(var(--outcome-win))' : 'rgb(var(--outcome-loss))' }}>{backupMsg.text}</p>
              )}

              <div className="mt-3">
                <button type="button" onClick={() => setShowPoints((v) => !v)} data-restore-toggle aria-expanded={showPoints}
                  className="ui-btn ui-raw" data-variant="ghost">
                  <BarInner kind="menu">Restore a backup…</BarInner>
                </button>
                {showPoints && (
                  <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-1" data-restore-points>
                    {(backup?.points ?? []).length === 0 && <li className="text-[11.5px]" style={{ color: 'var(--text-faint)' }}>No backups yet.</li>}
                    {(backup?.points ?? []).map((p) => (
                      <li key={`${p.source}:${p.name}`} className="flex items-center justify-between gap-2 rounded-[calc(10px*var(--rk))] px-2 py-1 text-[11.5px]"
                        style={{ background: 'var(--glass-fill)' }}>
                        <span className="min-w-0 truncate" style={{ color: 'var(--text-dim)' }}>
                          {new Date(p.taken).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                          <span style={{ color: 'var(--text-faint)' }}> · {p.source === 'folder' ? 'second copy, with charts' : 'journal only'}{p.sealed ? ' · sealed' : ''} · {(p.bytes / 1024 / 1024).toFixed(1)} MB</span>
                        </span>
                        <button type="button" onClick={() => void restorePoint(p)} disabled={backingUp} data-restore={p.name}
                          className="ui-btn ui-raw shrink-0" data-variant="ghost" data-size="small"
                          style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text-dim)' }}>
                          Restore
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Section>

            </>)}
            {cat === 'updates' && (<>
            <Section title={`What's new in ${currentNote()?.line ?? 'this version'}`} hint="The notes shown once after updating, again whenever you want them.">
              <Button opens="window" onClick={openWhatsNew} data-whats-new-open>Read what&rsquo;s new</Button>
            </Section>
            {upd ? (
              <Section
                title="Updates"
                hint="The installed app asks this project's GitHub releases whether a newer version exists — nothing about your journal is sent. A new version downloads in the background and installs when you close Signature."
              >
                <p data-update-line onClick={clickVersion} className="text-[11.5px] leading-snug" style={{ color: 'var(--text-dim)' }}>
                  <span className="font-medium" style={{ color: 'var(--text)' }}>Signature {upd.version}</span>
                  {' · '}{updateLine(upd)}
                </p>
                {upd.state !== 'unavailable' && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <TogglePill
                      checked={upd.auto !== false}
                      onChange={async (on) => {
                        const auto = await window.signature?.updates.setAuto(on);
                        setUpd((u) => (u ? { ...u, auto } : u));
                      }}
                      label="Check automatically"
                      hint="When the app opens and every few hours. Off, it only checks when you press Check now."
                    />
                    {upd.state === 'ready' && (
                      <Button title="Closes Signature, installs the new version and reopens it"
                        onClick={() => window.signature?.updates.install()}>Restart to update</Button>
                    )}
                    <Button title={upd.state === 'ready' ? 'Asks GitHub whether a version newer than the one waiting exists' : 'Asks GitHub now whether there is a newer version'}
                      disabled={upd.state === 'checking' || upd.state === 'downloading' || upd.rechecking} data-update-check
                      onClick={() => window.signature?.updates.check()}>{upd.state === 'ready' ? 'Check again' : 'Check now'}</Button>
                  </div>
                )}
              </Section>
            ) : (
              <Section title="Updates" hint="Updates come with the desktop app: it checks this project's releases and installs new versions when you close it.">
                <p className="text-[11.5px] leading-snug" style={{ color: 'var(--text-dim)' }} data-update-line onClick={clickVersion}>
                  {desk ? <>Signature {desk.version} · checking is not available in this window.</> : 'Open Signature from the desktop app to check for updates.'}
                </p>
              </Section>
            )}
            </>)}
            {cat === 'performance' && <PerformancePage Section={Section} version={upd?.version ?? desk?.version ?? ''}
              onHide={() => { setPerfPage(false); setPerf(false); setCat('updates'); }} />}
            {cat === 'replay' && <ReplayDataSettings Section={Section} />}
            {cat === 'export' && (<>
            <Section title="Export" hint="One zip: every trade as JSON and as a spreadsheet, your money movements, the journal as a readable document, and every chart screenshot.">
              <div className="flex flex-wrap gap-2">
                <a href="/api/export" download className="outline-none">
                  <Button tabIndex={-1} title="Downloads one zip with everything in the journal">Export everything</Button>
                </a>
                <a href="/api/export?format=csv" download className="outline-none" data-export-csv>
                  <Button tabIndex={-1} title="Every trade as one spreadsheet file — opens in Excel or Google Sheets">Trades as CSV</Button>
                </a>
              </div>
            </Section>
            <Section title="Import" hint="Restores from an export: the .zip (charts included) or its trades.json. Matched on id, so importing the same file twice changes nothing the second time.">
              <Button onClick={() => importRef.current?.click()} disabled={importing} title="Choose an export to bring back in">
                {importing ? 'Importing…' : 'Import…'}
              </Button>
              <input ref={importRef} type="file" accept="application/json,.json,application/zip,.zip" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) runImport(f); e.target.value = ''; }} />
              {importResult && <p className="mt-2 text-[11px] leading-snug" style={{ color: 'var(--text-dim)' }}>{importResult}</p>}
            </Section>
            <Section title="Trash" hint="Trades you deleted. Nothing is destroyed until you purge it there.">
              <Link href="/trash" className="outline-none" onClick={onClose}>
                <Button tabIndex={-1} title="Open the trash">Open the trash</Button>
              </Link>
            </Section>
            <Section title="Reset settings" hint="Puts every setting in this window back to its default. Touches no trade, no page and no money.">
              <Button onClick={reset} title="Every setting back to its default — your journal is not touched">Reset settings</Button>
            </Section>
            </>)}
        </SwapIn>
      </div>
            </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** The bottom-left cluster: theme above settings, on every screen. */
export function BottomLeftControls({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { prefs } = usePreferences();
  // With the side menu: rows at its foot, the tabs' shape, labelled when the menu is.
  const rail = prefs.nav === 'side';
  useEffect(() => {
    // A reminder's "open Settings" asks for open, not a toggle.
    const toggle = (e: Event) => setOpen((o) => ((e as CustomEvent<{ open?: boolean }>).detail?.open ? true : !o));
    window.addEventListener(SETTINGS_TOGGLE, toggle);
    return () => window.removeEventListener(SETTINGS_TOGGLE, toggle);
  }, []);

  return (
    <div className={rail ? 'fixed bottom-3 left-0 z-30 flex flex-col gap-1 px-2' : 'fixed bottom-4 left-4 z-30 flex flex-col items-start gap-2'}
      style={rail ? { width: 'var(--rail-w)' } : undefined} data-no-drag data-bottom-controls={rail ? 'rail' : 'corner'}>
      <SettingsPanel open={open} onClose={() => setOpen(false)} />
      {children}
      <motion.button
        type="button"
        onClick={() => setOpen((o) => !o)}
        whileTap={press}
        transition={spring}
        aria-label="Settings"
        title="Settings"
        className={rail ? RAIL_ROW : 'glass lg-card grid size-[34px] place-items-center rounded-full'}
        style={rail ? railRowStyle(open) : { color: 'var(--text-dim)' }}
        data-rail-bottom={rail ? 'settings' : undefined}
      >
        {/* Sliders, not a cog: a spoked circle sits directly above the sun of
            the theme toggle and reads as a second one. */}
        <motion.svg width={rail ? 20 : 16} height={rail ? 20 : 16} viewBox="0 0 20 20" fill="none" aria-hidden className="shrink-0"
          animate={{ rotate: open ? 90 : 0 }} transition={spring}>
          <path d="M3 6h5M12 6h5M3 14h9M16 14h1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="10" cy="6" r="2" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="14" cy="14" r="2" stroke="currentColor" strokeWidth="1.6" />
        </motion.svg>
        {rail && <span className="truncate text-[13px] font-medium" data-rail-label aria-hidden={!prefs.railLabels}>Settings</span>}
      </motion.button>
    </div>
  );
}

export type { Preferences };

/** Minimum confidence and the fallback stop-after, saved as they change. */
function RulesSettings() {
  const [rules, setRules] = useState<{ minConfidence: number; fallbackStopAfter: number } | null>(null);
  useEffect(() => { fetch('/api/rules').then((r) => r.json()).then(setRules).catch(() => {}); }, []);
  const save = (next: Partial<{ minConfidence: number; fallbackStopAfter: number }>) => {
    if (!rules) return;
    setRules({ ...rules, ...next });
    void fetch('/api/rules', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
  };
  if (!rules) return null;
  return (
    <div className="space-y-2.5" data-settings-rules>
      <div className="flex items-center justify-between gap-3 text-[12px]">
        <span style={{ color: 'var(--text-dim)' }}>Minimum confidence</span>
        <Segmented value={String(rules.minConfidence) as '1' | '2' | '3' | '4' | '5'} options={['1', '2', '3', '4', '5'] as const}
          onChange={(v) => save({ minConfidence: Number(v) })} />
      </div>
      <div className="flex items-center justify-between gap-3 text-[12px]">
        <span style={{ color: 'var(--text-dim)' }}>Stop after (losses)</span>
        <Segmented value={String(rules.fallbackStopAfter) as '1' | '2' | '3'} options={['1', '2', '3'] as const}
          onChange={(v) => save({ fallbackStopAfter: Number(v) })} />
      </div>
    </div>
  );
}
