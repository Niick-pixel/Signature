'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Segmented } from '@/components/ui/Segmented';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { press } from '@/lib/motion';
import { SHARE_PERIODS, shiftAnchor, type ShareFigures, type SharePeriod } from '@/lib/share';
import { drawShareCard, shareFileName } from '@/lib/shareCard';
import { ShareControls, ShareStage } from './ShareControls';
import { useDelivery, useShareArt } from './shareArt';

type Figures = ShareFigures & { account: string };

/** A day, a week or a month as a card. */
export function PeriodShare({ start }: { start: { period: SharePeriod; day: string; account?: string } }) {
  const { prefs } = usePreferences();
  const [period, setPeriod] = useState<SharePeriod>(start.period);
  const [anchor, setAnchor] = useState(start.day);
  // Hide P&L means the money stays hidden on the card too, unless you turn it back on here.
  const [money, setMoney] = useState(!prefs.hidePnl);
  const [figs, setFigs] = useState<Figures | null>(null);
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { done, save, copy } = useDelivery();
  const art = useShareArt(true, money);
  const account = start.account;

  useEffect(() => {
    let alive = true;
    const q = new URLSearchParams({ period, day: anchor, ...(account ? { account } : {}) });
    void fetch(`/api/share?${q}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Figures) => { if (alive) { setFigs(j); setFailed(false); } })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [period, anchor, account]);

  useEffect(() => { if (figs && art && canvas.current) drawShareCard(canvas.current, figs, { ...art, account: figs.account }); }, [figs, art]);

  const step = (by: -1 | 1) => setAnchor((a) => shiftAnchor(period, a, by));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ShareTitle />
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
      <ShareStage canvas={canvas} note={failed ? 'The figures could not be read just now.' : figs ? null : 'Drawing…'} />
      <ShareControls money={money} setMoney={setMoney} done={done} ready={figs != null}
        onSave={() => { if (figs) void save(canvas.current, shareFileName(figs)); }} onCopy={() => void copy(canvas.current)} />
    </>
  );
}

export function ShareTitle({ children = 'Share' }: { children?: React.ReactNode }) {
  return (
    <div>
      <h2 className="text-[17px] font-semibold tracking-tight">{children}</h2>
      <p className="text-[11.5px]" style={{ color: 'var(--text-faint)' }}>Drawn on this computer. Nothing is uploaded — save it or copy it, and it goes where you put it.</p>
    </div>
  );
}
