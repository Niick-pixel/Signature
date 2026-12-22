'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { spring } from '@/lib/motion';
import { usePreferences } from './PreferencesProvider';

/** Set once the tabs have been moved to the top on this machine, or the move was not needed. */
export const NAV_MOVE_KEY = 'signature:nav-capsule';

/**
 * Once per machine, in the desktop app: the tabs move from the side rail to the new top bar, with a small note
 * that puts them back in one press. Settings → Appearance → Navigation has the same choice at any time.
 */
export function NavMove() {
  const { prefs, update } = usePreferences();
  const [note, setNote] = useState(false);
  useEffect(() => {
    if (!window.signature?.isDesktop || window.location.pathname.startsWith('/cockpit')) return;
    try {
      if (window.localStorage.getItem(NAV_MOVE_KEY)) return;
      window.localStorage.setItem(NAV_MOVE_KEY, '1');
      const saved = JSON.parse(window.localStorage.getItem('signature:preferences') ?? 'null') as { nav?: string } | null;
      if (saved?.nav === 'top') return;
    } catch { return; }
    update({ nav: 'top' });
    setNote(true);
    // Mount only: this happens once in the life of the machine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <AnimatePresence>
      {note && prefs.nav === 'top' && (
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 14 }} transition={spring} role="status" data-nav-move
          className="glass fixed inset-x-0 bottom-5 z-[45] mx-auto flex w-max max-w-[calc(100vw-2rem)] items-center gap-3 rounded-full border py-2 pl-4 pr-2 text-[12.5px]"
          style={{ background: 'var(--bg-raised)', borderColor: 'var(--glass-stroke)', boxShadow: 'var(--shadow-card)' }}>
          <span>Your tabs are at the top now.</span>
          <button type="button" className="rounded-full px-3 py-1.5 font-medium" style={{ color: 'var(--text-dim)' }} data-nav-move-back
            onClick={() => { update({ nav: 'side' }); setNote(false); }}>Put them back on the side</button>
          <button type="button" className="rounded-full px-3 py-1.5 font-medium" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }} onClick={() => setNote(false)}>Keep</button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
