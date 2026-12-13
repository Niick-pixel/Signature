'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Overlay } from '@/components/ui/Overlay';
import { Segmented } from '@/components/ui/Segmented';
import { TogglePill } from '@/components/ui/TogglePill';
import { Button } from '@/components/ui/Button';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { press, springSnappy } from '@/lib/motion';
import { localDay } from '@/lib/day';
import { SHARE_PERIODS, shiftAnchor, type ShareFigures, type SharePeriod } from '@/lib/share';
import { SHARE_BACKGROUNDS, drawShareCard, shareFileName, type ShareBackground, type ShareFormat } from '@/lib/shareCard';

/** Open the share card from anywhere: the calendar, a day, Home. */
export const SHARE_OPEN = 'signature:share';
export interface ShareRequest { period: SharePeriod; day: string; account?: string }
export function openShare(req: ShareRequest) { window.dispatchEvent(new CustomEvent<ShareRequest>(SHARE_OPEN, { detail: req })); }

type Figures = ShareFigures & { account: string };

/** Your wallpaper as something a canvas can draw: the picture, or the video paused a second in. */
function loadWallpaper(bg: { name: string; kind: 'image' | 'video' } | null): Promise<CanvasImageSource | null> {
  if (!bg) return Promise.resolve(null);
  const src = `/api/backgrounds/${bg.name}`;
  return new Promise((resolve) => {
    if (bg.kind === 'image') {
      const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = src;
    } else {
      const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = src;
      v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
      v.onseeked = () => resolve(v); v.onerror = () => resolve(null);
    }
  });
}

function themeColours() {
  const cs = getComputedStyle(document.documentElement);
  return { bg: cs.getPropertyValue('--bg').trim() || '#e9e2d4', accent: cs.getPropertyValue('--accent').trim() || '138 82 5', dark: document.documentElement.dataset.mode === 'dark' };
}

/**
 * The share card: a day, a week or a month as a picture to save or copy. Drawn on this machine (lib/shareCard);
 * nothing is uploaded anywhere — where it goes after that is up to you.
 */
export function ShareSheet() {
  const { prefs, update } = usePreferences();
  const [req, setReq] = useState<ShareRequest | null>(null);
  const [period, setPeriod] = useState<SharePeriod>('month');
  const [anchor, setAnchor] = useState(localDay());
  const [money, setMoney] = useState(true);
  const [figs, setFigs] = useState<Figures | null>(null);
  const [failed, setFailed] = useState(false);
  const [wall, setWall] = useState<CanvasImageSource | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<ShareRequest>).detail;
      setReq(d); setPeriod(d.period); setAnchor(d.day); setDone(null); setFailed(false);
      // Hide P&L means the money stays hidden on the card too, unless you turn it back on here.
      setMoney(!prefs.hidePnl);
    };
    window.addEventListener(SHARE_OPEN, on);
    return () => window.removeEventListener(SHARE_OPEN, on);
  }, [prefs.hidePnl]);

  const open = req !== null;
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const q = new URLSearchParams({ period, day: anchor, ...(req?.account ? { account: req.account } : {}) });
    void fetch(`/api/share?${q}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Figures) => { if (alive) { setFigs(j); setFailed(false); } })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [open, period, anchor, req?.account]);

  const bgPref = prefs.background;
  useEffect(() => {
    if (!open || prefs.shareBackground !== 'wallpaper') return;
    let alive = true;
    void loadWallpaper(bgPref).then((w) => { if (alive) setWall(w); });
    return () => { alive = false; };
  }, [open, prefs.shareBackground, bgPref]);

  const background: ShareBackground = prefs.shareBackground;
  const format: ShareFormat = prefs.shareFormat;
  useEffect(() => {
    if (!open || !figs || !canvas.current) return;
    const font = getComputedStyle(document.body).fontFamily;
    const draw = () => canvas.current && drawShareCard(canvas.current, figs, { background, format, money, account: figs.account, wallpaper: wall, theme: themeColours(), font });
    draw();
    void document.fonts?.ready.then(draw);
  }, [open, figs, background, format, money, wall]);

  const blob = () => new Promise<Blob | null>((res) => canvas.current ? canvas.current.toBlob(res, 'image/png') : res(null));
  const save = async () => {
    const b = await blob(); if (!b || !figs) return;
    const url = URL.createObjectURL(b);
    const a = document.createElement('a'); a.href = url; a.download = shareFileName(figs); a.dataset.noTransition = '';
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    setDone('Saved');
  };
  const copy = async () => {
    const b = await blob(); if (!b) return;
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); setDone('Copied'); }
    catch { setDone('Could not copy — use Save instead'); }
  };
  useEffect(() => { if (!done) return; const t = window.setTimeout(() => setDone(null), 2200); return () => window.clearTimeout(t); }, [done]);

  const close = useCallback(() => setReq(null), []);
  const step = (by: -1 | 1) => setAnchor((a) => shiftAnchor(period, a, by));
  const hasWall = Boolean(prefs.background);

  return (
    <Overlay open={open} onClose={close} className="flex max-h-[94vh] w-[min(68rem,96vw)] flex-col rounded-[calc(26px*var(--rk))] p-5" scrim={{ opacity: 0.55 }}>
      <div data-share-sheet className="flex min-h-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold tracking-tight">Share</h2>
            <p className="text-[11.5px]" style={{ color: 'var(--text-faint)' }}>Drawn on this computer. Nothing is uploaded — save it or copy it, and it goes where you put it.</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-[12.5rem]" data-share-period>
              <Segmented value={period} onChange={(p) => setPeriod(p)} options={SHARE_PERIODS}
                labelFor={(p) => (p === 'day' ? 'Day' : p === 'week' ? 'Week' : 'Month')} compact />
            </div>
            <div className="flex items-center gap-1">
              <motion.button type="button" whileTap={press} onClick={() => step(-1)} aria-label="Earlier" data-share-prev
                className="glass grid size-8 place-items-center rounded-full text-[13px]">‹</motion.button>
              <motion.button type="button" whileTap={press} onClick={() => step(1)} aria-label="Later" data-share-next
                className="glass grid size-8 place-items-center rounded-full text-[13px]">›</motion.button>
            </div>
          </div>
        </div>

        <div className="relative min-h-0 overflow-hidden rounded-[18px]" style={{ background: 'var(--bg)', aspectRatio: format === 'wide' ? '16 / 9' : '1 / 1', maxHeight: '62vh', margin: '0 auto', width: format === 'wide' ? '100%' : 'min(100%, 62vh)' }}>
          {/* One canvas for the sheet's life: a keyed swap would leave the ref on the leaving one, and Save would read nothing. */}
          <canvas ref={canvas} data-share-canvas className="block size-full" />
          {(failed || !figs) && (
            <div className="absolute inset-0 grid place-items-center text-[13px]" style={{ color: 'var(--text-faint)' }}>
              {failed ? 'The figures could not be read just now.' : 'Drawing…'}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2" data-share-backgrounds>
          {SHARE_BACKGROUNDS.filter((b) => b.id !== 'wallpaper' || hasWall).map((b) => {
            const on = background === b.id;
            return (
              <motion.button key={b.id} type="button" whileTap={press} transition={springSnappy} data-share-bg={b.id}
                onClick={() => update({ shareBackground: b.id })} aria-pressed={on}
                className="relative rounded-full px-3 py-1.5 text-[12px] font-medium"
                style={{ border: `1px solid ${on ? 'rgb(var(--accent) / 0.7)' : 'var(--glass-stroke)'}`, background: on ? 'rgb(var(--accent) / 0.12)' : 'var(--glass-fill)', color: on ? 'rgb(var(--accent))' : 'var(--text-dim)' }}>
                {b.label}
              </motion.button>
            );
          })}
          <span className="mx-1 h-5 w-px" style={{ background: 'var(--glass-stroke)' }} />
          <div className="w-[9.5rem]" data-share-format>
            <Segmented value={format} onChange={(shareFormat) => update({ shareFormat })} options={['wide', 'square'] as const}
              labelFor={(f) => (f === 'wide' ? 'Wide' : 'Square')} compact />
          </div>
          <TogglePill checked={money} onChange={setMoney} label="Dollars" hint="Off: every figure in R, no dollar amount anywhere on the card." />
          <div className="ml-auto flex items-center gap-2">
            <AnimatePresence>
              {done && <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={springSnappy}
                className="text-[12px] font-medium" style={{ color: 'var(--text-dim)' }} data-share-done>{done}</motion.span>}
            </AnimatePresence>
            <Button onClick={() => void copy()} disabled={!figs} data-share-copy>Copy image</Button>
            <Button variant="primary" onClick={() => void save()} disabled={!figs} data-share-save>Save PNG</Button>
          </div>
        </div>
      </div>
    </Overlay>
  );
}
