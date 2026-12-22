'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { REPLAY_MS, tradeFileName, type ShareTradeFigures } from '@/lib/shareTrade';
import { drawTradeCard, tradeCardGround, type TradeGround } from '@/lib/shareTradeCard';
import { ShareControls, ShareStage } from './ShareControls';
import { ShareTitle } from './PeriodShare';
import { useDelivery, useShareArt } from './shareArt';

/** Without a price line there is less to watch. */
const LADDER_MS = 1800;
/** The window's own opening, left alone. */
const OPENS_MS = 450;
/** A video holds its last frame, so the result can be read before it loops. */
const HOLD_MS = 1500;
/** What a phone and every chat plays, first; WebM where this computer cannot write MP4. */
const VIDEO_TYPES = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

/** One trade as a card whose price replays: watch it, save it as a picture, or as a short video. */
export function TradeShare({ id }: { id: string }) {
  const { prefs } = usePreferences();
  const [money, setMoney] = useState(!prefs.hidePnl);
  const [figs, setFigs] = useState<ShareTradeFigures | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const ground = useRef<TradeGround | null>(null);
  const frame = useRef(0);
  const rec = useRef<MediaRecorder | null>(null);
  /** Where the replay stands, so a change of background mid-way carries on from there. */
  const at = useRef(1);
  const first = useRef(true);
  const opening = useRef(0);
  const { done, say, save, copy, download } = useDelivery();
  const art = useShareArt(true, money);
  const latest = useRef({ figs, art });
  useEffect(() => { latest.current = { figs, art }; }, [figs, art]);

  useEffect(() => {
    let alive = true;
    void fetch(`/api/share/trade?id=${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: ShareTradeFigures) => { if (alive) setFigs(j); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [id]);

  const paint = useCallback((u: number, to: HTMLCanvasElement | null = canvas.current) => {
    const { figs: f, art: a } = latest.current;
    if (f && a && to && ground.current) drawTradeCard(to, f, a, ground.current, u);
  }, []);

  const play = useCallback((then?: () => void) => {
    window.clearTimeout(opening.current);
    window.cancelAnimationFrame(frame.current);
    const ms = latest.current.figs?.path ? REPLAY_MS : LADDER_MS;
    const t0 = performance.now();
    setPlaying(true);
    const tick = (now: number) => {
      const u = Math.min(1, Math.max(0, (now - t0) / ms));
      at.current = u; paint(u);
      if (u < 1) { frame.current = window.requestAnimationFrame(tick); return; }
      setPlaying(false); then?.();
    };
    at.current = 0; paint(0);
    frame.current = window.requestAnimationFrame(tick);
  }, [paint]);

  // A new ground (background, shape, dollars, type): drawn once, then the frame the replay is on.
  useEffect(() => {
    if (!figs || !art) return;
    latest.current = { figs, art };
    ground.current = tradeCardGround(figs, art);
    // It plays once by itself, when the window has finished opening; with Reduce motion it opens finished, and Replay still plays it.
    if (first.current) {
      first.current = false;
      if (document.documentElement.dataset.reduceMotion !== 'true') { at.current = 0; opening.current = window.setTimeout(() => play(), OPENS_MS); }
    }
    paint(at.current);
  }, [figs, art, paint, play]);

  useEffect(() => () => {
    window.clearTimeout(opening.current);
    window.cancelAnimationFrame(frame.current);
    const r = rec.current; rec.current = null;
    if (r && r.state !== 'inactive') r.stop();
  }, []);

  /** The finished card on a canvas of its own: saving mid-replay still saves the whole picture. */
  const finished = () => { const c = document.createElement('canvas'); paint(1, c); return c; };

  const video = () => {
    const c = canvas.current; const f = figs;
    if (!c || !f || recording) return;
    const type = typeof MediaRecorder === 'undefined' ? undefined : VIDEO_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) { say('This computer cannot record a video'); return; }
    const stream = c.captureStream(60);
    const r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12_000_000 });
    const parts: Blob[] = [];
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    r.onerror = () => { rec.current = null; setRecording(false); say('The video could not be recorded'); };
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      // Closed half-way: nothing to keep.
      if (rec.current !== r) return;
      rec.current = null; setRecording(false);
      const kind = type.split(';')[0];
      download(new Blob(parts, { type: kind }), tradeFileName(f, kind === 'video/mp4' ? 'mp4' : 'webm')); say('Video saved');
    };
    rec.current = r; setRecording(true);
    r.start();
    play(() => {
      // The canvas only gives a frame when it is drawn on, so the hold is drawn too.
      const until = performance.now() + HOLD_MS;
      const hold = () => { paint(1); if (performance.now() < until) frame.current = window.requestAnimationFrame(hold); else if (r.state !== 'inactive') r.stop(); };
      frame.current = window.requestAnimationFrame(hold);
    });
  };

  const ready = figs != null && !recording;
  return (
    <>
      <ShareTitle>Share this trade</ShareTitle>
      <ShareStage canvas={canvas} note={failed ? 'The trade could not be read just now.' : figs ? null : 'Drawing…'} />
      {figs && !figs.path && (
        <p className="text-[11.5px]" style={{ color: 'var(--text-faint)' }} data-share-noprice>
          This computer has no price for this trade, so the card shows the result against its risk. Add a price file to its chart, or the day to Settings → Replay data, and the price is drawn here.
        </p>
      )}
      {figs?.path && !figs.path.exit && (
        <p className="text-[11.5px]" style={{ color: 'var(--text-faint)' }}>Add an exit time to this trade and its exit is marked on the line.</p>
      )}
      {/* While a video records, the card keeps still: a new background half-way would be in the video. */}
      <div className={`flex flex-col gap-3 ${recording ? 'pointer-events-none opacity-60' : ''}`} inert={recording}>
        <ShareControls money={money} setMoney={setMoney} done={recording ? 'Recording…' : done} ready={ready}
          onSave={() => { if (figs) void save(finished(), tradeFileName(figs, 'png')); }} onCopy={() => void copy(finished())}>
          <Button onClick={() => play()} disabled={!ready} data-share-replay={playing ? 'playing' : 'still'}>▶ Replay</Button>
          <Button onClick={video} disabled={!ready} data-share-video>Save video</Button>
        </ShareControls>
      </div>
    </>
  );
}
