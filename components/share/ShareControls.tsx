'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Segmented } from '@/components/ui/Segmented';
import { TogglePill } from '@/components/ui/TogglePill';
import { Button } from '@/components/ui/Button';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { press, springSnappy } from '@/lib/motion';
import { SHARE_BACKGROUNDS } from '@/lib/shareCard';
import { SharePictures } from './SharePictures';

/** Under every card: what it sits on, its shape, dollars or R, and where it goes. */
export function ShareControls({ money, setMoney, done, ready, onSave, onCopy, children }: {
  money: boolean; setMoney: (v: boolean) => void; done: string | null; ready: boolean; onSave: () => void; onCopy: () => void;
  /** More to do with this card, before Copy and Save. */
  children?: React.ReactNode;
}) {
  const { prefs, update } = usePreferences();
  const background = prefs.shareBackground;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2" data-share-backgrounds>
        {SHARE_BACKGROUNDS.filter((b) => b.id !== 'wallpaper' || prefs.background).map((b) => {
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
          <Segmented value={prefs.shareFormat} onChange={(shareFormat) => update({ shareFormat })} options={['wide', 'square'] as const}
            labelFor={(f) => (f === 'wide' ? 'Wide' : 'Square')} compact />
        </div>
        <TogglePill checked={money} onChange={setMoney} label="Dollars" hint="Off: every figure in R, no dollar amount anywhere on the card." />
        <div className="ml-auto flex items-center gap-2">
          <AnimatePresence>
            {done && <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={springSnappy}
              className="text-[12px] font-medium" style={{ color: 'var(--text-dim)' }} data-share-done>{done}</motion.span>}
          </AnimatePresence>
          {children}
          <Button onClick={onCopy} disabled={!ready} data-share-copy>Copy image</Button>
          <Button variant="primary" onClick={onSave} disabled={!ready} data-share-save>Save PNG</Button>
        </div>
      </div>
      {background === 'picture' && <SharePictures />}
    </>
  );
}

/** The card itself, at the shape chosen, with what to say while there is nothing to draw. */
export function ShareStage({ canvas, note }: { canvas: React.RefObject<HTMLCanvasElement | null>; note: string | null }) {
  const { prefs } = usePreferences();
  const wide = prefs.shareFormat === 'wide';
  return (
    <div className="relative min-h-0 shrink overflow-hidden rounded-[calc(18px*var(--rk))]" style={{ background: 'var(--bg)', aspectRatio: wide ? '16 / 9' : '1 / 1', maxHeight: '62vh', margin: '0 auto', width: wide ? 'min(100%, calc(62vh * 16 / 9))' : 'min(100%, 62vh)' }}>
      {/* One canvas for the sheet's life: a keyed swap would leave the ref on the leaving one, and Save would read nothing. */}
      <canvas ref={canvas} data-share-canvas className="block size-full" />
      {note && <div className="absolute inset-0 grid place-items-center text-[13px]" style={{ color: 'var(--text-faint)' }}>{note}</div>}
    </div>
  );
}
