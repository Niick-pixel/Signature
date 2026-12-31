'use client';

import { GlassLab } from './GlassLab';
import { MotionLab, useLabTab } from './MotionLab';
import { LensPill } from '@/components/glass/LensPill';
import { springSnappy } from '@/lib/motion';

/** The Glass Lab's two halves: Optics (the lens itself) and Motion (how windows, menus and notifications arrive). */
export function LabTabs() {
  const [tab, setTab] = useLabTab();
  return (
    <>
      <div className="flex items-center gap-2 px-3 pt-3" role="tablist" aria-label="Glass Lab" data-lab-tabs>
        {(['optics', 'motion'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} data-lab-tab={t} onClick={() => setTab(t)}
            className="relative rounded-full px-4 py-1.5 text-[12.5px] font-semibold" style={{ color: tab === t ? 'var(--text)' : 'var(--text-dim)', zIndex: tab === t ? 1 : undefined }}>
            {tab === t && <LensPill id="lab-tab" transition={springSnappy} />}
            <span className="relative">{t === 'optics' ? 'Optics' : 'Motion'}</span>
          </button>
        ))}
        <span className="text-[11.5px]" style={{ color: 'var(--text-faint)' }}>
          {tab !== 'motion' ? 'The lens: refraction, rim, frost — and what this machine can draw.' : 'How things arrive and leave: pick one per kind, tune it, copy your picks to me.'}
        </span>
      </div>
      {tab === 'optics' ? <GlassLab /> : tab === 'motion' ? <MotionLab /> : null}
    </>
  );
}
