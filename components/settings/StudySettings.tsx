'use client';

import Link from 'next/link';
import { Segmented } from '@/components/ui/Segmented';
import { TogglePill } from '@/components/ui/TogglePill';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { hm } from '@/lib/study';

type SectionComp = (p: { title: string; hint?: string; children: React.ReactNode }) => React.ReactElement;

/** Settings → Study room (Phase 5). */
export function StudySettings({ Section }: { Section: SectionComp }) {
  const { prefs, update } = usePreferences();
  return (
    <Section title="Study room" hint="Notes, playbooks and video notes with their trades; the study timer and its streak; focus mode. Press 7 to open it.">
      <div className="space-y-3" data-settings="study">
        <div>
          <span className="mb-1.5 block text-[11px]" style={{ color: 'var(--text-faint)' }}>Daily minimum — keeps the study streak</span>
          <Segmented<string> value={String(prefs.studyMin)} onChange={(v) => update({ studyMin: Number(v), studyMax: Math.max(prefs.studyMax, Number(v)) })}
            options={['30', '60', '90', '120', '150', '180']} labelFor={(v) => hm(Number(v))} />
        </div>
        <div>
          <span className="mb-1.5 block text-[11px]" style={{ color: 'var(--text-faint)' }}>Daily maximum — past it, the app says rest</span>
          <Segmented<string> value={String(prefs.studyMax)} onChange={(v) => update({ studyMax: Number(v), studyMin: Math.min(prefs.studyMin, Number(v)) })}
            options={['60', '120', '150', '180', '240', '300']} labelFor={(v) => hm(Number(v))} />
        </div>
        <div>
          <span className="mb-1.5 block text-[11px]" style={{ color: 'var(--text-faint)' }}>Time study with</span>
          <Segmented<'app' | 'cube'> value={prefs.studyClock} onChange={(studyClock) => update({ studyClock })} options={['cube', 'app']}
            labelFor={(v) => (v === 'cube' ? 'My own timer (the cube)' : "The app's timer")} />
        </div>
        {prefs.studyClock === 'cube' && (
          <div>
            <span className="mb-1.5 block text-[11px]" style={{ color: 'var(--text-faint)' }}>My timer is set to — each block logged is this long</span>
            <Segmented<string> value={String(prefs.cubeMinutes)} onChange={(v) => update({ cubeMinutes: Number(v) })} options={['5', '10', '25', '50']} labelFor={(v) => `${v} min`} />
          </div>
        )}
        {prefs.studyClock === 'app' && <div>
          <span className="mb-1.5 block text-[11px]" style={{ color: 'var(--text-faint)' }}>Timer length (a soft chime when it is reached; it keeps counting)</span>
          <Segmented<string> value={String(prefs.studyTimerLength)} onChange={(v) => update({ studyTimerLength: Number(v) })} options={['0', '25', '45', '60', '90']} labelFor={(v) => (v === '0' ? 'Just count up' : `${v} min`)} />
        </div>}
        <div className="flex flex-wrap gap-2">
          <TogglePill checked={prefs.studyChime} onChange={(studyChime) => update({ studyChime })} label="Chime" />
          <TogglePill checked={prefs.studyTab} onChange={(studyTab) => update({ studyTab })} label="Study tab in the title bar" hint="Off: still at key 7 and from here." />
          <TogglePill checked={prefs.strategyTab} onChange={(strategyTab) => update({ strategyTab })} label="Strategies tab in the title bar" hint="Off: still at key 9." />
        </div>
        <Link href="/study" className="inline-block rounded-full border px-3 py-1.5 text-[12px] font-medium" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }}>Open the study room →</Link>
      </div>
    </Section>
  );
}
