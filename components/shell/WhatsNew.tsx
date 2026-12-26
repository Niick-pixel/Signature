'use client';

import { useEffect, useState } from 'react';
import { Overlay, dialogIsOpen } from '@/components/ui/Overlay';
import { Button } from '@/components/ui/Button';
import { WELCOME_KEY } from './DailyWelcome';
import { WHATS_NEW_KEY, WHATS_NEW_OPEN, currentNote, whatsNewAction } from '@/lib/whatsNew';

/*
  What's new (lib/whatsNew.ts): once, the first time the desktop app opens on a new release line.
  It waits its turn — after the daily welcome and any other dialog — so it never covers something
  you were about to answer. Settings → Updates opens it again (openWhatsNew).
*/

export function openWhatsNew() {
  window.dispatchEvent(new Event(WHATS_NEW_OPEN));
}

const read = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* a convenience */ } };

export function WhatsNew() {
  const [open, setOpen] = useState(false);
  const note = currentNote();

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(WHATS_NEW_OPEN, onOpen);
    return () => window.removeEventListener(WHATS_NEW_OPEN, onOpen);
  }, []);

  useEffect(() => {
    // Only the desktop app updates itself; a browser tab on the dev server has nothing to announce.
    if (!note || !window.signature?.isDesktop || window.location.pathname.startsWith('/cockpit')) return;
    const usedBefore = !!(read(WELCOME_KEY) || read('signature:start-screen-done'));
    const action = whatsNewAction(note.line, read(WHATS_NEW_KEY), usedBefore);
    if (action === 'mark') write(WHATS_NEW_KEY, note.line);
    if (action !== 'show') return;
    // Its turn: the window in use, nothing else on top, for a moment.
    let clear = 0;
    const t = window.setInterval(() => {
      const free = document.visibilityState === 'visible' && !dialogIsOpen() && !document.querySelector('[data-glass-drop]');
      clear = free ? clear + 1 : 0;
      if (clear >= 3) { window.clearInterval(t); setOpen(true); }
    }, 500);
    return () => window.clearInterval(t);
  }, [note]);

  if (!note) return null;
  const close = () => { write(WHATS_NEW_KEY, note.line); setOpen(false); };

  return (
    <Overlay open={open} onClose={close} className="w-[min(34rem,calc(100vw-2rem))] max-h-[min(40rem,calc(100vh-3rem))] overflow-y-auto rounded-[calc(24px*var(--rk))] p-6">
      <div data-whats-new={note.line} aria-label={`What's new in ${note.line}`}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'rgb(var(--accent))' }}>What&rsquo;s new · {note.line}</p>
        <h2 className="mt-1 text-[22px] font-semibold tracking-tight">{note.title}</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: 'var(--text-dim)' }}>{note.lede}</p>
        <ul className="mt-4 space-y-3">
          {note.points.map((p) => (
            <li key={p.head} className="flex gap-3">
              <span aria-hidden className="mt-[7px] size-1.5 shrink-0 rounded-full" style={{ background: 'rgb(var(--accent))' }} />
              <span className="text-[13px] leading-relaxed">
                <span className="font-semibold">{p.head}. </span>
                <span style={{ color: 'var(--text-dim)' }}>{p.body}</span>
              </span>
            </li>
          ))}
        </ul>
        {note.notYet?.length ? (
          <div className="mt-4 rounded-[calc(14px*var(--rk))] px-3 py-2.5 text-[12px] leading-relaxed" style={{ background: 'var(--glass-fill)', color: 'var(--text-dim)' }} data-whats-new-not-yet>
            <span className="font-semibold" style={{ color: 'var(--text)' }}>Not yet: </span>{note.notYet.join(' ')}
          </div>
        ) : null}
        <div className="mt-5 flex justify-end">
          <Button onClick={close} data-whats-new-close>Got it</Button>
        </div>
      </div>
    </Overlay>
  );
}
