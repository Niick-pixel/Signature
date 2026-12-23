// Liquid glass 2 for Chromium / Electron. No dependencies.
// Bends the real page behind an element using Snell's law through a curved glass edge.

const NS = 'http://www.w3.org/2000/svg';
const maps = new Map(); // same shape = same map, computed once
const live = new Map(); // every glass element, for glassDoctor()
let host, uid = 0;

export const canRefract = CSS.supports('backdrop-filter', 'blur(1px)') &&
  /Chrome\/|Electron\//.test(navigator.userAgent);
const reduced = (q) => matchMedia(`(prefers-reduced-${q}: reduce)`).matches;

/** Draws how far each pixel is bent. Red = left/right, green = up/down, grey = no bend.
    Blue = how close to the rim, so the rim stays sharp while the middle is frosted. */
function bendMap(w, h, o) {
  const key = [w, h, o.radius, o.bezel, o.depth, o.ior, o.zoom].join();
  if (maps.has(key)) return maps.get(key);
  const r = Math.min(o.radius, w / 2, h / 2);
  const bezel = Math.min(o.bezel, w / 2, h / 2);
  const dist = (x, y) => { // distance to the edge of a rounded rectangle, negative inside
    const qx = Math.abs(x - w / 2) - w / 2 + r, qy = Math.abs(y - h / 2) - h / 2 + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
  const height = (u) => (1 - (1 - u) ** 4) ** 0.25; // the soft squircle edge of the glass
  const dx = new Float32Array(w * h), dy = new Float32Array(w * h), rim = new Float32Array(w * h);
  let max = 0.001;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = i + .5, y = j + .5, d = -dist(x, y), k = j * w + i;
    let bx = -(x - w / 2) * o.zoom, by = -(y - h / 2) * o.zoom;
    if (d < bezel) {
      const u = Math.max(.004, d / bezel), t = Math.max(0, Math.min(1, (u - .5) / .5));
      rim[k] = 1 - t * t * (3 - 2 * t);
      const slope = (height(Math.min(1, u + .004)) - height(u - .004)) / .008 * (o.depth / bezel);
      const inAngle = Math.atan(slope), outAngle = Math.asin(Math.sin(inAngle) / o.ior);
      const push = (height(u) + .35) * o.depth * Math.tan(inAngle - outAngle);
      const nx = dist(x + 1, y) - dist(x - 1, y), ny = dist(x, y + 1) - dist(x, y - 1);
      const n = Math.hypot(nx, ny) || 1;
      bx -= nx / n * push; by -= ny / n * push;
    }
    dx[k] = bx; dy[k] = by;
    max = Math.max(max, Math.abs(bx), Math.abs(by));
  }
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = c.getContext('2d'), img = ctx.createImageData(w, h);
  for (let k = 0; k < w * h; k++) {
    img.data[k * 4] = 127.5 + 127.5 * dx[k] / max;
    img.data[k * 4 + 1] = 127.5 + 127.5 * dy[k] / max;
    img.data[k * 4 + 2] = 255 * rim[k];
    img.data[k * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const out = { url: c.toDataURL(), scale: max * 2 };
  if (maps.size > 80) maps.delete(maps.keys().next().value);
  maps.set(key, out);
  return out;
}

const make = (name, attrs, parent) => {
  const el = document.createElementNS(NS, name);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  parent.append(el);
  return el;
};

/**
 * Turns an element into glass. It must have no glass, filter, opacity or mask on a parent.
 * depth: glass thickness in px. bezel: width of the curved edge. ior: 1.5 is real glass.
 * zoom: magnifies the middle. blur: frosting of the middle only. fringe: colour split at the rim.
 */
export function glass(el, options = {}) {
  const o = { bezel: 20, depth: 26, ior: 1.5, zoom: 0, blur: 8, fringe: .06, saturate: 1.4, ...options };
  el.classList.add('lg');
  if (!canRefract || reduced('transparency')) {
    el.classList.add('lg-frost');
    live.set(el, null);
    return { set() {}, appear() {}, destroy() { live.delete(el); el.classList.remove('lg', 'lg-frost'); } };
  }
  if (!host) {
    host = make('svg', { width: 0, height: 0, 'aria-hidden': true, style: 'position:absolute' }, document.body);
  }
  const id = `lg-${++uid}`;
  const f = make('filter', { id, x: 0, y: 0, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' }, host);
  const image = make('feImage', { x: 0, y: 0, result: 'map', preserveAspectRatio: 'none' }, f);
  const soft = make('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: o.blur, result: 'soft' }, f);
  // Red, green and blue bend by slightly different amounts, as in real glass.
  const bends = [0, 1, 2].map((ch) => {
    const b = make('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', xChannelSelector: 'R', yChannelSelector: 'G', result: `b${ch}` }, f);
    const row = (n) => (n === ch ? [0, 1, 2, 3, 4].map((i) => +(i === ch)) : [0, 0, 0, 0, 0]).join(' ');
    make('feColorMatrix', { in: `b${ch}`, values: `${row(0)} ${row(1)} ${row(2)} 0 0 0 1 0`, result: `c${ch}` }, f);
    return b;
  });
  make('feBlend', { in: 'c0', in2: 'c1', mode: 'screen', result: 'rg' }, f);
  make('feBlend', { in: 'rg', in2: 'c2', mode: 'screen', result: 'rgb' }, f);
  make('feGaussianBlur', { in: 'rgb', stdDeviation: .7, result: 'bent' }, f); // smooths stair-steps along the bend
  if (o.blur >= 1) { // sharp bent rim laid over a frosted middle
    make('feColorMatrix', { in: 'map', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0', result: 'rim' }, f);
    make('feComposite', { in: 'bent', in2: 'rim', operator: 'in', result: 'edge' }, f);
    const m = make('feMerge', {}, f);
    make('feMergeNode', { in: 'soft' }, m);
    make('feMergeNode', { in: 'edge' }, m);
  }

  let scale = 0, strength = 1, timer = 0;
  const bend = () => bends.forEach((b, i) => b.setAttribute('scale', scale * strength * (1 + (i - 1) * o.fringe)));
  const draw = () => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    if (!w || !h) return;
    const radius = o.radius ?? (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
    const m = bendMap(w, h, { ...o, radius });
    for (const n of [f, image]) { n.setAttribute('width', w); n.setAttribute('height', h); }
    image.setAttribute('href', m.url);
    scale = m.scale;
    bend();
  };
  draw();
  // glass.css applies this with !important, so an app's old blur rules can't win over it.
  el.style.setProperty('--lg-lens', `url(#${id}) saturate(${o.saturate})`);
  live.set(el, id);
  const ro = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(draw, 60); });
  ro.observe(el);

  return {
    set(next) { Object.assign(o, next); soft.setAttribute('stdDeviation', o.blur); draw(); },
    /** Glass forms by bending light, not by fading in. */
    appear(ms = 420) {
      if (reduced('motion')) return;
      const t0 = performance.now();
      const step = (t) => {
        const p = Math.min(1, (t - t0) / ms);
        strength = 1 - (1 - p) ** 3;
        bend();
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    destroy() { ro.disconnect(); clearTimeout(timer); f.remove(); live.delete(el); el.style.removeProperty('--lg-lens'); el.classList.remove('lg'); },
  };
}

/** One light for the whole window: rims catch it from wherever the pointer is. */
export function light(root = document) {
  let queued = false, e;
  const paint = () => {
    queued = false;
    root.querySelectorAll('.lg').forEach((el) => {
      const b = el.getBoundingClientRect();
      if (!b.width || b.bottom < 0 || b.top > innerHeight) return;
      const x = e.clientX - b.left, y = e.clientY - b.top;
      el.style.setProperty('--lg-angle', `${Math.atan2(y - b.height / 2, x - b.width / 2) * 57.2958 + 90}deg`);
      el.style.setProperty('--lg-x', `${x}px`);
      el.style.setProperty('--lg-y', `${y}px`);
    });
  };
  root.addEventListener('pointermove', (ev) => {
    e = ev;
    if (!queued) { queued = true; requestAnimationFrame(paint); }
  }, { passive: true });
}

const rgba = (c) => {
  const n = (c.match(/[\d.]+/g) || []).map(Number);
  return /^rgba?\(/.test(c) ? { l: (.299 * n[0] + .587 * n[1] + .114 * n[2]) / 255, a: n[3] ?? 1 } : null;
};
const behind = (el, x, y) => document.elementsFromPoint(x, y).filter((n) => !el.contains(n) && !n.contains(el) && !n.closest('.lg'));

/** Small glass turns dark or light to suit what's behind it. data-tone on content overrides the guess. */
export function adapt(el, scroller = window) {
  const check = () => {
    const b = el.getBoundingClientRect();
    const under = document.elementsFromPoint(b.left + b.width / 2, b.top + b.height / 2).filter((n) => !el.contains(n) && !n.closest('.lg'));
    let tone;
    for (const n of [...under, document.body, document.documentElement]) {
      const marked = n.closest('[data-tone]');
      if (marked) { tone = marked.dataset.tone; break; }
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c && c.a > .5) { tone = c.l > .55 ? 'light' : 'dark'; break; }
    }
    if (tone) el.dataset.on = tone;
  };
  let q = false;
  scroller.addEventListener('scroll', () => { if (!q) { q = true; requestAnimationFrame(() => { q = false; check(); }); } }, { passive: true });
  addEventListener('resize', check);
  check();
}

/**
 * Segmented switch. The thumb lifts into a lens, stretches with speed and springs into place.
 * Markup: .lg-switch > .lg-bar + button[role=radio]... + .lg-thumb
 */
export function glassSwitch(root, onChange = () => {}) {
  const bar = root.querySelector('.lg-bar'), thumb = root.querySelector('.lg-thumb');
  const items = [...root.querySelectorAll('button')];
  glass(bar, { blur: 8, bezel: 20, depth: 26 });
  glass(thumb, { blur: 0, bezel: 15, depth: 14, zoom: .12, fringe: .07 });
  let now = Math.max(0, items.findIndex((b) => b.getAttribute('aria-checked') === 'true'));
  let x = 0, v = 0, goal = 0, held = false, frame = 0, last = 0, moved = false, startX = 0;
  const spot = (i) => items[i].offsetLeft;
  const paint = () => {
    const s = Math.min(.28, Math.abs(v) / 5200), lift = root.classList.contains('lifted') ? 1.12 : 1;
    thumb.style.transform = `translateX(${x}px) scale(${lift * (1 + s)}, ${lift * (1 - s * .5)})`;
  };
  const tick = (t) => {
    const dt = Math.min(.032, (t - last) / 1000 || .016);
    last = t;
    for (let i = 0; i < 4; i++) { v += ((goal - x) * (held ? 900 : 260) - v * (held ? 52 : 22)) * dt / 4; x += v * dt / 4; }
    if (!held && Math.abs(goal - x) < .3 && Math.abs(v) < 6) {
      x = goal; v = 0; frame = 0; root.classList.remove('lifted'); return paint();
    }
    paint();
    frame = requestAnimationFrame(tick);
  };
  const run = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); } };
  const choose = (i, silent) => {
    const changed = i !== now;
    now = i; goal = spot(i);
    items.forEach((b, n) => { b.setAttribute('aria-checked', n === i); b.tabIndex = n === i ? 0 : -1; });
    if (silent || reduced('motion')) { x = goal; v = 0; paint(); } else { root.classList.add('lifted'); run(); }
    if (changed && !silent) onChange(i, items[i]);
  };
  const size = () => { thumb.style.width = `${items[now].offsetWidth}px`; choose(now, true); };
  new ResizeObserver(size).observe(root);
  root.addEventListener('pointerdown', (e) => {
    held = true; moved = false; startX = e.clientX;
    root.setPointerCapture(e.pointerId);
    root.classList.add('lifted'); run();
  });
  root.addEventListener('pointermove', (e) => {
    if (!held) return;
    if (Math.abs(e.clientX - startX) > 4) moved = true;
    const left = root.getBoundingClientRect().left;
    if (moved) goal = Math.max(spot(0), Math.min(spot(items.length - 1), e.clientX - left - thumb.offsetWidth / 2));
  });
  const drop = (e) => {
    if (!held) return;
    held = false;
    const at = e.clientX - root.getBoundingClientRect().left;
    const near = (p) => items.reduce((a, b, i) => (Math.abs(b.offsetLeft + b.offsetWidth / 2 - p) < Math.abs(items[a].offsetLeft + items[a].offsetWidth / 2 - p) ? i : a), 0);
    choose(e.type === 'pointercancel' ? now : near(moved ? goal + thumb.offsetWidth / 2 : at));
  };
  root.addEventListener('pointerup', drop);
  root.addEventListener('pointercancel', drop);
  root.addEventListener('click', (e) => { // screen readers and keyboard; the pointer is handled above
    const i = items.indexOf(e.target.closest('button'));
    if (i >= 0 && e.detail === 0) choose(i);
  });
  root.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    choose((now + step + items.length) % items.length);
    items[now].focus();
  });
  size();
  return { choose };
}

/**
 * Soft colour behind the whole app, so the glass has something to bend.
 * colors: two or three CSS colours. strength: 0 to 1.
 */
export function backdrop(colors, strength = .5) {
  document.querySelector('.lg-backdrop')?.remove();
  const el = document.createElement('div');
  el.className = 'lg-backdrop';
  el.setAttribute('aria-hidden', 'true');
  el.style.opacity = strength;
  el.innerHTML = [0, 1, 2].map((i) => `<i style="--c:${colors[i % colors.length]}"></i>`).join('');
  document.body.prepend(el);
  return el;
}

/** Bold stripes behind everything. If the glass edges don't bend them, the glass is broken. */
export function stripes(on = true) {
  document.querySelector('.lg-stripes')?.remove();
  if (!on) return;
  const el = document.createElement('div');
  el.className = 'lg-stripes';
  document.body.append(el);
}

/** Says why glass isn't showing. Run it in the console or a test. An empty problems list means it's sound. */
export function glassDoctor() {
  const name = (n) => n.tagName.toLowerCase() + (n.id ? `#${n.id}` : '') + [...n.classList].slice(0, 3).map((c) => `.${c}`).join('');
  const rows = [], general = [];
  if (!canRefract) general.push('This browser engine cannot bend light. Only frosted glass is possible here.');
  if (reduced('transparency')) general.push('Windows "Transparency effects" is off, so the kit is showing frosted glass on purpose.');
  if (!live.size) general.push('glass() was never called. The kit is not in use.');
  for (const [el, id] of live) {
    const bad = [], b = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (!el.isConnected) { rows.push({ el: name(el), problems: ['Removed from the page without destroy(). Leak.'] }); continue; }
    if (!b.width || !b.height) continue; // hidden right now
    if (!el.classList.contains('lg')) bad.push('The "lg" class was wiped, probably by a framework re-render.');
    if (id && !cs.backdropFilter.includes(id) && !el.matches('.lg-switch:not(.lifted) .lg-thumb')) bad.push('Something overrides its backdrop-filter.');
    if (id && !document.getElementById(id)) bad.push('Its SVG filter is missing from the page.');
    const fill = rgba(cs.backgroundColor) || { a: +(cs.backgroundColor.match(/\/\s*([\d.]+)\)/)?.[1] ?? 1) };
    if (fill.a > .5 && !el.matches('.lg-tint, .lg-sheet')) bad.push(`Its fill is ${Math.round(fill.a * 100)}% solid and hides the glass. Aim for 10 to 30%.`);
    if (cs.backgroundImage !== 'none') bad.push('It has a background image or gradient painted over the glass.');
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const c = getComputedStyle(p);
      const why = c.backdropFilter !== 'none' ? 'backdrop-filter' : c.filter !== 'none' ? 'filter' : +c.opacity < 1 ? 'opacity' :
        c.maskImage !== 'none' ? 'mask' : c.clipPath !== 'none' ? 'clip-path' : c.mixBlendMode !== 'normal' ? 'mix-blend-mode' :
        /filter|opacity|mask|clip-path/.test(c.willChange) ? 'will-change' : '';
      if (why) { bad.push(`BLIND: parent ${name(p)} has ${why}. Move the glass out of it, or make it a sibling.`); break; }
    }
    // A solid child on top hides the glass as well.
    const cover = [...el.children].find((k) => {
      const kb = k.getBoundingClientRect(), c = rgba(getComputedStyle(k).backgroundColor);
      return c && c.a > .6 && kb.width * kb.height > b.width * b.height * .8;
    });
    if (cover) bad.push(`Child ${name(cover)} covers it with a solid background.`);
    // Is there anything to bend near its rim?
    const seen = new Set();
    let rich = false;
    for (let i = 0; i < 12; i++) for (const y of [b.top + 5, b.bottom - 5]) {
      const x = b.left + (b.width * (i + .5)) / 12;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const hit = behind(el, x, y).find((n) => {
        const c = getComputedStyle(n), f = rgba(c.backgroundColor);
        return /^(img|svg|canvas|video|path|circle|rect)$/i.test(n.tagName) || c.backgroundImage !== 'none' || (f && f.a > .02);
      });
      if (hit && (/^(img|svg|canvas|video|path)$/i.test(hit.tagName) || getComputedStyle(hit).backgroundImage !== 'none')) rich = true;
      seen.add(hit || 'page');
    }
    if (!rich && seen.size < 2 && !document.querySelector('.lg-backdrop, .lg-stripes')) bad.push('FLAT: only one plain colour is behind it, so there is nothing to bend. Use backdrop() or let content scroll under it.');
    rows.push({ el: name(el), problems: bad });
  }
  if ([...live.values()].filter(Boolean).length && live.size > 12) general.push(`${live.size} glass pieces exist. Aim for six visible at once.`);
  const problems = rows.reduce((n, r) => n + r.problems.length, general.length);
  return { ok: !problems, pieces: live.size, general, rows };
}
