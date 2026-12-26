import { InTitleBar, MergedHeader } from '@/components/shell/TitleSlot';
import { TitleBarSpace } from '@/components/shell/TitleBar';
import { ReplayScreen } from '@/components/replay-session/ReplayScreen';

export const dynamic = 'force-dynamic';

/**
 * The Replay: blind sessions on the bars downloaded from Dukascopy or HistData (its own page sets it up; Settings → Replay data holds the rest).
 * Not to be confused with the replay days of FX Replay backtests (lib/replay.ts), which this leaves alone.
 */
export default function ReplayPage() {
  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <div className="signature-enter flex min-h-0 flex-1 flex-col mx-auto w-full max-w-[var(--page-wide)] px-6 pb-4 pt-2">
        <InTitleBar
          merged={<MergedHeader title={<>Replay</>} sub={<>Blind sessions on your Replay data · no date until the end</>} data="replay" />}
          inline={<h1 className="mb-2 text-[22px] font-semibold tracking-tight">Replay</h1>}
        />
        <div className="min-h-0 flex-1"><ReplayScreen /></div>
      </div>
    </div>
  );
}
