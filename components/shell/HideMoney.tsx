'use client';

import { useEffect } from 'react';
import { showsMoney } from '@/lib/money-text';
import { usePreferences } from './PreferencesProvider';

/**
 * Hide money, on every screen. Some figures say they are money (data-money); many never did, so while money is
 * hidden this marks whatever shows a dollar amount, as it appears, before it is painted. The blur, and the peek on
 * hover, are globals.css's. It does nothing at all while money is shown.
 */
export function HideMoney() {
  const { prefs } = usePreferences();
  const on = prefs.hidePnl;
  useEffect(() => {
    if (!on) return;
    const own = (el: Element) => { let s = ''; for (const n of el.childNodes) if (n.nodeType === 3) s += n.nodeValue; return s; };
    const mark = (el: Element | null) => {
      if (!el || el.closest('[data-money], [data-money-auto], script, style, textarea, [contenteditable]') || !showsMoney(own(el))) return;
      // A filter does not work on part of an SVG text, only on the whole of it.
      (el.closest('text') ?? el).setAttribute('data-money-auto', '');
    };
    const scan = (root: Node) => {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue?.includes('$')) mark(n.parentElement);
    };
    scan(document.body);
    const seen = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') mark(m.target.parentElement);
        else { mark(m.target as Element); m.addedNodes.forEach((n) => { if (n.nodeType === 1) scan(n); }); }
      }
    });
    seen.observe(document.body, { childList: true, characterData: true, subtree: true });
    return () => { seen.disconnect(); document.querySelectorAll('[data-money-auto]').forEach((n) => n.removeAttribute('data-money-auto')); };
  }, [on]);
  return null;
}
