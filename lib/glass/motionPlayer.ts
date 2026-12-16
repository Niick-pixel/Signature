/**
 * Plays a lib/glass/motions animation on a panel. Sampled once into keyframes and handed to the browser, as
 * lib/glass/dropPlayer does: the panel's transform and its contents' fade run on the compositor at the
 * display's own rate. The panel's own opacity, filter and clip are never touched (each would make it a
 * backdrop root and cut its glass off from what it bends): the glass fades through its own layers (::before,
 * ::after), and a reveal clips the contents, not the glass.
 */
import { boxOf, type Box } from './drop';
import { closeFrame, closeProgress, closeSeconds, openFrame, openTiming, type Frame, type MotionDef, type MotionParams } from './motions';

const RATE = 120;
const ID = 'motion-lab';

export interface Played { done: Promise<void>; stop: () => void; seconds: number }

/** The panel's own box as laid out, ignoring any transform. */
export function homeOf(panel: HTMLElement): Box {
  const prev = panel.style.transform;
  panel.style.transform = 'none';
  const r = panel.getBoundingClientRect();
  panel.style.transform = prev;
  const radius = parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 18;
  return boxOf({ left: r.left, top: r.top, width: panel.offsetWidth, height: panel.offsetHeight }, radius);
}

/** Every animation this player started on the panel and its children, stopped. */
export function stopMotion(panel: HTMLElement) {
  for (const a of panel.getAnimations({ subtree: true })) if (a.id === ID) a.cancel();
}

/**
 * Plays it. `rate` slows everything (0.25 = slow motion) on top of the animation's own speed. Opening leaves
 * the panel at rest; closing leaves it hidden (visibility), for the caller to keep or unmount.
 */
export function playMotion(panel: HTMLElement, d: MotionDef, m: MotionParams, origin: Box | null, opening: boolean, rate = 1): Played {
  stopMotion(panel);
  panel.style.visibility = '';
  const to = homeOf(panel);
  const from = origin ?? { x: to.x, y: to.y, hw: 20, hh: 20, r: 20 };
  const kids = Array.from(panel.children) as HTMLElement[];
  const rowEls = kids.filter((k) => k.hasAttribute('data-mrow'));
  const rows = rowEls.length;
  const pr = panel.getBoundingClientRect();
  const offsets = kids.map((k) => { const r = k.getBoundingClientRect(); return { x: r.left - pr.left, y: r.top - pr.top, w: r.width, h: r.height }; });

  const scale = Math.max(0.05, m.speed * rate);
  const T = (opening ? openTiming(d, m, from, to, rows).rest : closeSeconds()) + 0.02;
  const seconds = T / scale;
  const n = Math.max(2, Math.ceil(T * RATE));
  const frames: Frame[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * T;
    frames.push(opening ? openFrame(d, m, from, to, rows, t) : closeFrame(d, m, from, to, rows, closeProgress(t)));
  }
  // Eased onto exact rest over the last stretch (a jelly cut off at the cap would otherwise jump), so clearing
  // the animations at the end changes nothing on screen.
  if (opening) {
    const mix = (a: number, b: number, k: number) => a + (b - a) * k;
    for (let i = 0; i <= n; i++) {
      const u = Math.max(0, Math.min(1, (i / n - 0.82) / 0.18));
      if (!u) continue;
      const k = u * u * (3 - 2 * u), f = frames[i];
      frames[i] = {
        ...f, x: mix(f.x, 0, k), y: mix(f.y, 0, k), sx: mix(f.sx, 1, k), sy: mix(f.sy, 1, k), rotX: mix(f.rotX, 0, k),
        radius: f.radius == null ? null : mix(f.radius, to.r, k), glass: mix(f.glass, 1, k), content: mix(f.content, 1, k), blur: mix(f.blur, 0, k),
        clip: k >= 1 ? null : f.clip,
        rows: f.rows?.map((r) => ({ x: mix(r.x, 0, k), y: mix(r.y, 0, k), opacity: mix(r.opacity, 1, k), scale: mix(r.scale, 1, k), rot: mix(r.rot, 0, k) })) ?? null,
      };
    }
  }

  const tilt = frames.some((f) => Math.abs(f.rotX) > 0.01);
  const lgOn = !!panel.dataset.lgOn;
  const afterRest = Number(getComputedStyle(panel, '::after').opacity) || 1;
  const panelK: Keyframe[] = [], before: Keyframe[] = [], after: Keyframe[] = [], plain: Keyframe[] = [];
  const kidK: Keyframe[][] = kids.map(() => []);
  frames.forEach((f, i) => {
    const offset = i / n;
    const r = f.radius ?? to.r;
    panelK.push({
      offset,
      transform: `translate(${f.x.toFixed(2)}px, ${f.y.toFixed(2)}px)${tilt ? ` perspective(900px) rotateX(${f.rotX.toFixed(2)}deg)` : ''} scale(${f.sx.toFixed(4)}, ${f.sy.toFixed(4)})`,
      borderRadius: `${(r / Math.max(0.01, f.sx)).toFixed(1)}px / ${(r / Math.max(0.01, f.sy)).toFixed(1)}px`,
      '--lg-ix': (1 / Math.max(0.05, f.sx)).toFixed(3), '--lg-iy': (1 / Math.max(0.05, f.sy)).toFixed(3),
    } as Keyframe);
    before.push({ offset, opacity: f.glass.toFixed(3) });
    after.push({ offset, opacity: (f.glass * afterRest).toFixed(3) });
    plain.push({ offset, opacity: f.glass.toFixed(3) });
    const even = Math.min(f.sx, f.sy);
    kids.forEach((k, j) => {
      const o = offsets[j];
      const row = f.rows && k.hasAttribute('data-mrow') ? f.rows[rowEls.indexOf(k)] : null;
      const kf: Keyframe = { offset };
      if (row) {
        const unsquash = f.rowsUnsquash ? ` scale(${(1 / Math.max(0.05, f.sx)).toFixed(4)}, ${(1 / Math.max(0.05, f.sy)).toFixed(4)})` : '';
        kf.transform = `translate(${row.x.toFixed(2)}px, ${row.y.toFixed(2)}px) rotate(${row.rot.toFixed(2)}deg)${unsquash}`;
        kf.opacity = (row.opacity * f.content).toFixed(3);
      } else {
        // Contents grow evenly while the glass is uneven: never squashed text.
        kf.transform = f.rowsUnsquash ? `scale(${(1 / Math.max(0.05, f.sx)).toFixed(4)}, ${(1 / Math.max(0.05, f.sy)).toFixed(4)})` : `scale(${(even / Math.max(0.01, f.sx)).toFixed(4)}, ${(even / Math.max(0.01, f.sy)).toFixed(4)})`;
        kf.opacity = f.content.toFixed(3);
      }
      kf.filter = f.blur > 0.05 ? `blur(${f.blur.toFixed(2)}px)` : 'blur(0px)';
      if (f.clip) kf.clipPath = `circle(${f.clip.r.toFixed(1)}px at ${(f.clip.x - o.x).toFixed(1)}px ${(f.clip.y - o.y).toFixed(1)}px)`;
      else if (frames.some((g) => g.clip)) kf.clipPath = `circle(${(Math.hypot(pr.width, pr.height) * 2).toFixed(0)}px at 50% 50%)`;
      kidK[j].push(kf);
    });
  });

  // Children grow evenly about the panel's centre; unsquashed rows about their own top.
  const saved = kids.map((k) => k.style.transformOrigin);
  kids.forEach((k, j) => {
    const o = offsets[j];
    k.style.transformOrigin = frames.some((f) => f.rowsUnsquash) ? '50% 0' : `${(pr.width / 2 - o.x).toFixed(1)}px ${(pr.height / 2 - o.y).toFixed(1)}px`;
  });
  panel.style.transformOrigin = '50% 50%';
  panel.dataset.glassDrop = opening ? 'open' : 'close';

  const opts: KeyframeAnimationOptions = { duration: seconds * 1000, fill: 'both', easing: 'linear', id: ID };
  const anims: Animation[] = [panel.animate(panelK, opts)];
  if (lgOn) {
    anims.push(panel.animate(before, { ...opts, pseudoElement: '::before' }));
    anims.push(panel.animate(after, { ...opts, pseudoElement: '::after' }));
  } else anims.push(panel.animate(plain, opts));
  kids.forEach((k, j) => anims.push(k.animate(kidK[j], opts)));

  let over = false;
  let resolve!: () => void;
  const done = new Promise<void>((r) => { resolve = r; });
  const finish = () => {
    if (over) return; over = true;
    if (!opening) panel.style.visibility = 'hidden';
    for (const a of anims) a.cancel();
    kids.forEach((k, j) => { k.style.transformOrigin = saved[j]; });
    panel.style.transformOrigin = '';
    delete panel.dataset.glassDrop;
    resolve();
  };
  anims[0].finished.then(finish, finish);
  return { done, stop: finish, seconds };
}
