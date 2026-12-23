'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WidgetState } from '@/db/statsBoard';

/**
 * The costly widgets waiting behind the front of a stack (registry `lazy`): the page leaves them out, and each is
 * worked out when its stack is pointed at or turned to. `query` is the page's own scope; `page` changes identity
 * whenever the server drew it afresh, and then what was fetched is fetched again (the old one stays up meanwhile).
 */
export function useLateWidgets(page: { states: Record<string, WidgetState> }, query: Record<string, string>) {
  const q = new URLSearchParams(Object.entries(query).sort(([a], [b]) => a.localeCompare(b))).toString();
  const [got, setGot] = useState<Record<string, { q: string; st: WidgetState }>>({});
  const asked = useRef(new Map<string, object>());
  const now = useRef({ q, page });
  useEffect(() => { now.current = { q, page }; }, [q, page]);

  const need = useCallback((uid: string) => {
    if (asked.current.get(uid) === page) return;
    asked.current.set(uid, page);
    const still = () => now.current.q === q && now.current.page === page;
    void fetch(`/api/stats-board?${q}${q ? '&' : ''}widget=${encodeURIComponent(uid)}`)
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((st: WidgetState) => { if (still()) setGot((prev) => ({ ...prev, [uid]: { q, st } })); })
      .catch(() => {
        if (!still()) return;
        asked.current.delete(uid);
        setGot((prev) => ({ ...prev, [uid]: { q, st: { ...page.states[uid], failed: true, vm: { kind: 'text', headline: 'This did not load.', tone: 'neutral', body: 'Turn to it again to retry.' } } } }));
      });
  }, [page, q]);

  const states = useMemo(() => {
    const out = { ...page.states };
    // Still marked `later`: shown now, and asked for again because the page is newer.
    for (const [uid, g] of Object.entries(got)) if (out[uid]?.later && g.q === q) out[uid] = { ...g.st, later: true };
    return out;
  }, [page.states, got, q]);
  return { states, need };
}
