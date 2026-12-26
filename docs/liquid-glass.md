# Liquid Glass — the plan

The goal: glass that behaves like glass. It bends what is behind it, splits light at its rim, catches the colour
of what sits next to it, grows and merges like a liquid, and has something moving behind it worth seeing.
Three phases, each shipped and usable on its own, each ending with the app visibly different.

## What we have, and why it does not read as glass

- `.glass` is a translucent fill + `backdrop-filter: blur() saturate()` + a top highlight (globals.css), and
  `GlassLight` moves a glow under the pointer. That is frost, not glass: nothing is refracted.
- The glass is on the wrong layer. Cards, chips and every option pill are glass, so nothing stands out.
  Apple's rule: glass is the control layer floating over content; content is solid.
- Nothing behind it. Cream has `--glass-blur: none` and a flat ground; the New trade window and the Home
  column switch blur off entirely (frames of 200–300 ms when they had it).
- Nothing moves under it (the no-scroll layout), so even real glass would show a still picture.

## The technique (proven in the lab, Dec 14)

Chromium — which Electron is — accepts an SVG filter as a `backdrop-filter`. The filter:

1. `feGaussianBlur` (frost, 0–3 px).
2. `feImage` loads a **displacement map** generated from the shape: neutral grey inside, and at the rim the
   outward normal of the shape, strongest at the edge and fading over the bezel (a squircle dome's slope).
   Looking through the rim you see what lies *beyond* it — the lens compresses the outside in.
3. Three `feDisplacementMap`s at slightly different scales, one per colour channel, recombined with
   `feComposite arithmetic`: **dispersion**, the rainbow fringe at the rim.
4. `saturate` to make colour behind it glow.

Around it: the element's box is the shape **plus a margin**, and a mask clips it to the shape. The margin is
what lets the rim sample what sits *next to* the glass — the calculator's orange bleeding into its neighbour.

Shapes are **signed distance fields**. A rounded rect, a circle, and the smooth union of two (`smin`) all
feed the same map generator, so a drop growing into a window, or two drops merging, is one code path.

Lessons the lab paid for:
- `feImage` width/height must be **pixels**. `100%` is of the hidden 0×0 `<svg>`; a map with no size reads as
  "shift everything by −scale/2" — the whole interior slides up-left and fringes everything.
- Decode a map before swapping it in (double buffer), or a frame draws with no map.
- The drop shadow must exist **only outside** the shape. Under it, the glass refracts its own shadow and
  turns grey.
- An ancestor with `filter`, `opacity < 1`, `mask`, `clip-path` or `mix-blend-mode` becomes the backdrop root:
  glass inside it sees only that ancestor. Entrance animations must animate the glass itself (shape, scale
  of the map), never fade a wrapper.
- Small surfaces need full-resolution maps (half resolution shows stair-steps in the fringe); big ones can
  use 0.3×, the rim is soft anyway.
- Cost: rebuilding maps on the main thread is 20–50 ms a frame (headless, no GPU). Build only when the shape
  changes, never when it only moves; move generation off the main thread.

More, from building Phase 1 into the app:
- A shadow that fades exponentially never reaches zero; where its box ends it draws a faint rectangle around
  every control. It is windowed to zero inside the margin (tested).
- Turbopack ships `new Worker(new URL('./x.ts', import.meta.url))` as the raw TypeScript file in a production
  build. The worker is compiled by `scripts/build-glass-worker.mjs` into `public/glass-maps.worker.js`,
  committed, and a unit test fails when it drifts from its source (`npm run glass:worker`).
- Where the time goes: in a browser without a GPU, four lab surfaces cost 11 fps against 43 without them,
  moving or still — the filters, not the maps (built off the main thread and mostly reused). On a GPU these
  filters run in Skia's GPU backend; the Glass Lab's Measure is what decides, per machine.
- Glass is attached with pseudo-elements, so no React tree is touched: any element with `[data-liquid]` (or a
  title-bar `.bar-ctl`) gets a surface from `components/glass/LiquidEngine`.

## Phase 1 — The lens engine

The physics, one surface type, and a lab inside the app to tune and measure it.

1. **`lib/glass/sdf.ts`** (pure, tested): circle, rounded rect, capsule, smooth union/blend, gradient.
2. **`lib/glass/maps.ts`** (pure, tested): displacement, mask, specular and outer-shadow fields from an SDF and a
   bezel profile (squircle / circle / lip). Tests: interior exactly neutral; rim normal points out; map
   symmetric for a symmetric shape; no shadow inside the shape.
3. **Map worker**: generation in a Web Worker with `OffscreenCanvas.convertToBlob`; a cache keyed by shape and
   quantised size, so the same chip size is built once per session.
4. **`<LiquidGlass>`**: one component owning the filter, mask, rim light, outer shadow and margin;
   props for shape, bezel, refraction, dispersion, frost, tint. Double-buffered map swaps.
5. **Light**: a rim highlight lit from a light direction, a dimmer back-rim, and the light follows the pointer
   (the desktop version of tilting the phone).
6. **Glass Lab** (Settings → Appearance → Glass → Open the lab): the four lab scenes — lens over moving solids,
   merging drops, the calculator, the opening window — with sliders and a frame-time meter. Your machine's
   numbers decide the budgets.
7. **Fallback ladder**, chosen once from measured frame time and re-checked: full (refraction + dispersion) →
   refraction only → frost (today's) → solid. Reduce motion and battery saver step down. Never a stutter.
8. First real surfaces: the title bar as a floating capsule, the account chip, the plan chip, the New trade
   button.

Done when: the lab runs at 60 fps on your machine with four surfaces; the title bar bends what passes under
it; no test regresses; lint and type checks clean.

## Phase 2 — Liquid motion

Glass that moves like liquid, and a background that moves under it.

1. **Spring physics** (pure, tested): damped springs with separate x/y stiffness for a jelly lag; one spring
   drives the shape, so the map is rebuilt only while it moves.
2. **Drop open/close**: the New trade window starts as a drop at the button that opened it, springs into the
   full window (overshoot, a wobble, settle), and its contents fade in only after it settles. Closing runs it
   back into the button. The same for menus, popovers, the account picker and the welcome.
3. **Morphing selection**: segmented controls (Backtest/Demo/Live, sessions, instruments, Long/Short, 0/1/2
   rows) get one glass blob that **slides and stretches** between options, merging and splitting like
   mercury, instead of a highlight that jumps.
4. **Press response**: a pressed control swells into a lens for a moment (the calculator), magnifying its
   label and catching the colour around it.
5. **Living wallpaper** (Settings → Appearance → Background):
   - **Ribbon, Waves, Silk**: glass, sheets and cloth in the theme's own colours, moving slowly and never repeating (they replaced the drifting colour balls).
   - **Session light**: colour moving through Asia → London → NY AM → Lunch → PM, a clock of the day.
   - **Discipline glow**: warms as today's plan is followed; never reacts to P&L, so it never rewards a
     broken rule.
   - **Your image**: a local file in `./data`, never uploaded.
   - **Plain**.
   Drawn on one canvas, GPU-composited, paused when the window is hidden, frozen under Reduce motion.
6. **Content passes under the glass**: page changes slide beneath the title bar; the equity line draws under it.

Done when: the New trade window opens as a drop and closes back into its button at 60 fps; segmented
controls morph; the wallpaper moves under the title bar; e2e checks the open/close path and the fallback.

### Phase 2 — what was built (Dec 14)

- **Living wallpaper** (`lib/glass/wallpaper`, `components/glass/Wallpaper`; Settings → Appearance → Glass →
  Behind the glass): Ribbon (the default), Waves, Silk, Session light, Discipline glow, Plain. Drawn by a shader
  (`lib/glass/wallpaperShaders`) at a size the machine keeps up with; before that, one canvas at half (shapes) or
  a fifth (soft light) of the screen's pixels, scaled up; 30 fps at Full, 24 at Lens, 12 at Frost, one still
  frame at Solid or under Reduce motion; stopped while hidden and while the New trade window is open. Not
  behind the Glass Lab or your own background (which wins). The discipline glow reads only
  `/api/today`'s prep and rules kept: its input type has no P&L field, and a test holds it to never green.
  Per machine, in localStorage, like the glass level.
- **The drop** (`lib/glass/drop` pure and tested, `lib/glass/dropPlayer` on screen): New trade leaves its
  button as a clear drop, springs (overshoot, settle) into the window while it frosts over, and hands over to
  the window, which is now glass itself (`data-liquid="22,1,7"`), once its own maps are on screen; then the
  contents fade in. Closing: contents fade, the window runs back into the button, critically damped so it
  never bounces out again; the drop outlives the navigation. Classic, Solid, Frost and Reduce motion keep the
  old window exactly.
- **Morphing selection**: every `Segmented` pill is a lens tinted with its option's colour, sliding on an
  underdamped spring (ζ ≈ 0.54) so it stretches across and wobbles as it lands. A transform, so no rebuilds
  mid-slide.
- **Press swell**: glass controls swell to 108% under a press and spring back with a wobble.
- **Pointer light** (`lib/glass/light`): the title bar's rims are lit from the pointer when it is near,
  quantized to eight directions so a move re-lights a control only when it crosses into another eighth. Only
  the title bar: on every pill of a busy screen, the first pass in each direction rebuilt dozens of maps at
  once and held up the screen under the cursor.

Lessons:
- A surface whose shape changes every frame never showed while moving: each finished build was discarded
  because a newer size was already wanted. The latest finished maps now always go on screen (the pump builds
  the newer one next); drawn at the maps' own size and centred, the shape is never stretched.
- Nothing that fades may contain the drop: it lives in `<body>`, above the tint (z 56), and the tint itself
  fades by its colour, not its opacity.
- A frosted window over a tinted page barely shows as it moves; the drop starts clear (frost 1, 24% tint)
  and frosts to exactly the window's glass (frost 7, 66%), so the hand-over is invisible.

Moved to Phase 3: **content under the title bar** (the bar leaves the page flow, which changes the height
maths of every screen; it belongs with the layer pass), and **menus, popovers and the welcome as drops**
(each opens its own way today; they move to the drop with the chrome inventory).

## Phase 3 — The whole app in glass, and perfected

0. **Carried from Phase 2**: content passes under the glass title bar; menus, popovers, the account picker
   and the welcome open and close as drops.
1. **Layer pass**: content becomes solid paper (cards, rows, fields, the form's option rows); glass goes on
   chrome only — title bar, toolbars, segmented controls, Take/Pass bar, menus, popovers, toasts, the decision
   timer, sheets' frames. An inventory of every surface, signed off screen by screen.
2. **Adaptive tint**: glass darkens over dark content and lightens over light content (the wallpaper is
   ours, so we know what is under it); labels on glass keep contrast in both.
3. **Edge cases**: glass over glass (never refract a refraction), scaling with text size, multi-monitor DPI
   changes, window resize, high-contrast mode, printing and share cards (solid).
4. **Every theme**: Cream, Espresso, Sage, Nightfall and the rest tuned for refraction, tint and rim light;
   the Theme studio gets glass sliders.
5. **Performance hardening**: a budget per surface; maps pre-built for common sizes at startup; profiling on
   the build machine; the fallback ladder tested in e2e.
6. **3.4 release**: a "What's new" sheet on the first launch after updating, with before/after.

Done when: every screen passes the inventory; 60 fps on the drop open with the wallpaper moving; Solid and
Classic remain exactly as they are for anyone who prefers them.

### Phase 3 — what was built (Dec 14)

- **Dialogs and menus as drops** (`components/glass/useGlassDrop.ts`): Overlay (every centred dialog),
  Select's listbox and the account picker open out of what was pressed (`lastPressed()`, a capture-phase
  pointerdown remembered for a second) and close back into it. Menus use their own spring (MENU: rests in
  ~0.43 s, 2.5× quicker than a window) and an 86% tint instead of a window's 66%. A dialog with a solid
  `surface` keeps the old rise-and-fade.
- **Glass over glass**: any ancestor with its own `backdrop-filter` became the backdrop root of the glass
  inside it (the Segmented pill turned into a grey slab). `:has([data-lg-on])` now drops that ancestor's
  frost, and an e2e walks every screen for ancestors that would cut glass off.
- **Content under the bar**: at Full or Lens the scroller slides up beneath a frosted title bar
  (`--titlebar-h` measured by a ResizeObserver); Classic keeps the hard edge.
- **Edge cases**: high contrast and forced colours turn glass, drops and the wallpaper off; the OS Reduce
  motion stills the wallpaper and the drops; printing leaves out the glass layers and the wallpaper; a change
  of screen DPI rebuilds the maps.
- **Legibility**: labels on clear glass carry a soft halo in the page's ground, so they read over a bright
  blob or a dark row alike. Honest note: this is not per-pixel adaptive tint — the tint is per theme.
- **Layers, first pass**: over a living wallpaper, content panels (`.glass` without `data-lg-on`) turn
  near-solid paper (86% of the raised ground) while controls, the bar, menus and windows stay glass. Screenshots
  of six themes showed a blurred wallpaper blob turning the dark themes' stat cards magenta under green figures.
- **3.4 and What's new** (`lib/whatsNew.ts`, `components/shell/WhatsNew.tsx`): the desktop app shows the
  notes once on the first launch of a new release line (never on a fresh install), after the daily welcome
  and any dialog; Settings → Updates reopens them. CI versions builds 3.4.N.

- **Tab strip**: its edge fade (a mask, so a backdrop root) now applies only while the tabs overflow and
  scroll; a strip that fits leaves the active tab's glass bending the page. While it scrolls, the fade wins.
- **Analytics stays at the bar, by decision**: the hub is a fitted board (its grid sizes to the window and
  scrolls only when it cannot fit), with a filter and blurb row above it. Nothing passes under the bar there.

Still open: true adaptive tint sampled from what is behind; per-theme tuning with sliders in the Theme
studio; maps pre-built at startup; the 60 fps target confirmed on real hardware (Glass Lab → Measure).

## The rework after 3.4.257 (Dec 15) — "half baked again"

The user measured the 3.4.257 build and found: the New trade drop empty until it landed and flickering;
big windows' borders pixelated; button rims "spinning like crazy" when anything moved near them; the hover
glow too strong; Smoke too dark; half the controls not glass at all; tab switches not liquid. Researched
first (kube.io, "Liquid Glass in the Browser"; Apple's material talks), then rebuilt.

### Refraction (lib/glass/maps.ts)
- **The profile is a real lens.** A convex squircle surface, y = ⁴√(1 − (1 − x)⁴), and Snell's law at
  n = 1.5 give the shift per pixel; its onset is eased over a short lip, normalised so the peak is 1,
  peaking ~17% into the bezel and fading to nothing by ~70% (tested: smooth, no step over 0.06).
- **It shifts inward.** A convex lens gathers: every pixel samples from inside the shape, never from
  outside it. The old map shifted outward and hardest at the very edge — so anything passing the edge
  was smeared round the rim: the "spinning" border.
- **No pointer light.** The rim light used to follow the pointer in 8 steps, each a map rebuild — the rest
  of the spin. A room light at a fixed angle now, as Apple does.
- **Rounded rects are vectors.** The lens is clipped by the element's own `border-radius`
  (`::before { border-radius: inherit }`), the rim is a 1px gradient ring (mask-composite exclude), and the
  bitmap is displacement only — so a 1300px window's edge is as sharp as its text at any density. Only free
  shapes (the Lab's circle and melting drops) keep bitmap mask, specular and shadow.

### The drop (lib/glass/drop.ts, dropPlayer.ts)
- **The window itself flies**, by transform alone (translate + scale, transform-origin centre). Its glass
  is built once at its own size; nothing is rebuilt or swapped in flight — the old separate drop element
  rebuilt four maps every few frames (the flicker) and was empty (the contents only came at the end).
- **The motion** (pure, tested): a round droplet about the button's height swells at the button
  (`detach` 70 ms), leaves on a travel spring, and grows on a growth spring with one soft overshoot; the
  height trails the width by 35 ms (the jelly); while small it stretches along its path (a droplet gives,
  a window-sized drop is heavy and keeps its shape). A menu: the same, ~3× as quick. Closing: critically
  damped into 0.62 × the button.
- **The contents ride in it** from the first frame, rising with the growth but never faster than over
  200 ms, and are scaled back by the glass's uneven part about the window's centre, so text grows evenly
  while the glass wobbles.
- **Clear while a droplet** (`--lg-clear`, registered, non-inherited, eased on the lens alone), tinting up
  into a window; **the rim stays a crisp 1–1.5px ring at any scale** (the inverse scales `--lg-ix/iy`,
  registered and non-inherited, so only the window and its rim restyle — never its contents).
- **Off the repaint path.** Measured with a Chrome trace: the corner, the tint and the contents' opacity
  each repainted the whole window per frame. Now the contents are on their own layers in flight, the
  per-frame tint is gone, and the corner is only written when the on-screen corner would be > 0.75px off.
- **Timed by the frames' own clock** (rAF timestamps, first frame t = 0). Verified with Playwright's
  paused clock (`clock.install()` + `pauseAt`, and rAF fed `performance.now()` — the fake rAF otherwise
  hands real time through): poses at 0, 50, 100, 150, 220, 320, 450 ms photographed and checked.
- **A real flicker found on the way:** DecisionFlow (the first step of New trade) played its own Framer
  rise-in on the very element the flight moves — two writers on `transform` every frame, and `opacity`
  cutting the glass off. It now skips its entrance inside the sheet, as NewTradeForm did.

### Tabs (lib/glass/slide.ts)
The title bar's pill and every Segmented control's pill move as a drop: the leading edge on a quick spring
(ω 30, ζ 0.78), the trailing edge on a softer one (ω 19, ζ 0.6), so it stretches across the gap, thins
while stretched (area kept by 45%), and lands as its back catches up. Sampled from the springs into WAAPI
keyframes (60/s, linear between samples), so it runs on the compositor while the new screen is built.
Segmented no longer uses Framer's `layoutId` (a JS-stepped spring on the busiest thread).

### Every control
Full refraction everywhere is not possible, and not honest to promise: a lens inside a frosted card bends
only the card's frost (the backdrop-root rule — enforced by the "never cut off" e2e check). So: the chrome,
toolbars, pills and windows are true lenses; every other bordered control (Button, chips, toggles, in cards
and widgets) takes the same material — a lit top rim, a sheen, a pointer-following light (GlassLight), a
lift on hover and a squeeze-and-spring on press (`scale`/`translate`, never `transform`, which Framer owns).
Liquid only; layered over each control's colours, never recolouring meaning.

### Smoke
Now between light and dark: a light-mid gray (#b3b6bb ground, #c2c5c9 cards) with ink type, as a light
theme. Every colour that carries meaning was deepened for the grayer ground and checked: ≥ 4.5:1 on a card,
≥ 4:1 on the bare ground.

### Measuring
Headless Chromium here rasterises on the CPU (SwiftShader), so its frame times are not a user's: an idle
dashboard is ~50 ms a frame. What carries over is the main-thread work per frame (style, layout, paint),
read from a trace — ~1.5 ms a frame in flight — and the relative raster cost of each change (transform-only
flight ≈ 755 ms raster; with per-frame corner + tint + opacity ≈ 1.49 s; now ≈ 1.2–1.3 s with the corner
the remaining part). The Glass Lab's meter on the user's machine is the number that matters.

## Rules carried through

- Glass never carries meaning by colour alone, and never colours a broken rule green.
- Classic and Solid stay one click away; nothing here is forced.
- Local only: no network, no telemetry; your wallpaper image stays in `./data`.
- Each phase ships with tests for the pure parts (SDF, maps, springs) and e2e for the visible paths.

## Clear glass, a compositor drop (after 3.4.258, Dec 15)

Feedback on 3.4.258: the New trade drop still popped and stuttered on a 280 Hz screen, was too quick to
follow, and the glass read as frosted plastic next to Apple's ("Meet Liquid Glass", WWDC25 session 219).

**What the session says, and what we took from it**

- *Lensing, not scattering*: "previous materials scattered light; this one bends, shapes and concentrates
  it". The controls lost their frost (0.6 → 0) and most of their tint (55% → 16% of the glass fill), so
  they are clear lenses, and the rim profile changed (below) so what is under them visibly warps.
- *Highlights respond to geometry*: the rim is lit hard where it faces the light (top left) and where light
  leaves (bottom right), and is never fully dark between; an inner glow just inside the rim gives the
  material thickness.
- *Shadows for separation*: a contact shadow plus a wide soft one, so a control floats.
- *Bigger glass is thicker*: windows keep some frost (3.5) and a stronger rim (refraction 1.4).
- *Materialise, don't fade*: windows grow out of their button as a drop.
- Not done (browser limits): shadows that change with what is behind, tint that adapts to content
  brightness, light that follows device motion.

**The lens profile.** The Snell-through-a-squircle profile with a wide eased onset peaked a few pixels in
and fell to nothing by 0.7 of the bezel: calm, but almost invisible, and a solid passing under the rim
showed twice (unshifted at the very edge, shifted just inside). Now: a short lip (the first ~10% of the
bezel) that squeezes the backdrop into a bright, compressed edge, then a smooth fall all the way to the
flat middle that magnifies. `scaleFor` caps the strength at `MAX_SHIFT`, so x + shift(x) always increases:
the mapping can never fold, and nothing is shown twice or torn (tested at refraction up to 10). Still
inward only: a backdrop-filter has nothing outside its box to sample.

**The drop on the compositor.** The flight used to be drawn by requestAnimationFrame, so when React
mounted the form the main thread missed frames and the next frame jumped to a half-grown window. Now
`poseAt` is sampled once (100 keyframes a second) into Web Animations: the window's transform and its
contents' fade and counter-scale are compositor animations and keep the display's own rate (60, 144 or
280 Hz) whatever the main thread does. Only the corner radius and the rim's scale are main-thread
animations; if they lag a frame the shape is off by a pixel, never the motion. The last fifth eases onto
the exact resting pose, so the hand-over is seamless.

**Three beats, about three times slower.** A bud comes out of the button at a third of the droplet's size
(~0.25 s), leaves and travels while still small, then swells into the window from 0.42 s with one soft
overshoot: open at ~1.06 s (was ~0.35 s), at rest by ~2.6 s. Its contents come up as it grows, fully up
before it is full size. Menus stay quick (~0.17 s); closing takes ~0.5 s.

**Smoke** is a dark theme again, on a lighter slate gray (#53575e) than the first dark Smoke (#4a4d52),
with soft white type and pastel meaning colours, all ≥ 4.5:1 on a card.

## One material everywhere (after 3.4.259, Dec 15)

An audit of every page in Mist with Liquid glass and the top nav found four materials where there should be one:
only the title bar's controls were lenses; page toolbars (Filters, Cards, Customize, Share) were plain bordered
fills; segmented tracks and chip groups were raised white `.glass` slabs with their own shadow (glass on glass); and
bordered chips carried a white linear sheen the lenses don't have.

- **Lenses**: every `.bar-ctl` (LiquidEngine `TARGETS` is now `.bar-ctl, [data-liquid]`), and every moving selection
  pill (`data-liquid="8" data-lg-sel` on the HubTabs, StudyRoom, MorningCheckIn and GlassChoice pills).
- **Grooves**: `[data-track]` (Segmented), `.bar-seg`, glass radiogroups and tablists, and text fields. A soft
  recess, no border, no outer shadow, no backdrop. The selection is what floats.
- **Controls that can't be lenses** (too many, or animated by Framer): the same rim as a lens, drawn with
  `--lq-rim` inset shadows, a small `--lq-lift`, and their neutral fill thinned on the control itself
  (`--glass-fill: color-mix(var(--lq-fill) 34%, transparent)`), so accent and outcome fills are never touched.
- **Cards** share the rim, so a card and a button read as one material at two thicknesses.

The rail's theme button now opens the Theme studio; T still opens the quick grid of six.

## Settings, buttons, toggles and a glass slider (after 3.4.260)

- **Button** (components/ui/Button) is a lens everywhere: a primary keeps its colour as the glass's tint
  (`--lg-tint: rgb(accent / .88)`), a danger button a breath of red, a plain one is clear.
- **TogglePill** is a lens; on, its colour tints the glass (inline `--lg-tint`, which beats the hover rule).
- **Fields** (`Input` in components/ui/Field, marked `data-field`) are grooves, with a focus ring.
- **Settings** is a window lens like New trade, at 90% ground (at 62% the rows behind ghosted through the text),
  with a sliding glass pill for the chosen category.
- **Slider** (components/ui/Slider): the native range input stays, invisible, on top (keys, drag, screen readers);
  the groove, the fill and the thumb are drawn. The thumb is a lens; held, it swells (scale 1.55 × 1.45) and
  clears to 10% tint, so the groove and fill show through it bent, the way iOS 26's slider thumb does.
- **The pointer light lets go**: GlassLight clears `--mx/--my` on the element it lit when the pointer moves to
  another, or out of the window. Before, the glow stayed where the pointer left the button.

## Performance pass and the planner (after 3.4.261)

Measured in headless Chromium (software rendering, so only the ratios mean anything):

| What | Before | After |
|---|---|---|
| New trade flight, frame time | 167–183 ms | 100–133 ms |
| Planner sitting on Plan, frame time | 117 ms | 67 ms |

What it cost, and what changed:
- **The window's own refraction in flight.** The backdrop under a moving, growing window changes every frame, and
  its displacement (plus every button lens riding in it) was re-run per frame. In flight the window now frosts
  (`blur(3px) saturate(1.4)`) and nothing inside it refracts; the bend comes in when it lands.
- **The flight is quicker**: OPEN is 1.7× the 3.4.259 pace, open in ~0.64 s, at rest by ~1.55 s.
- **The required glow repainted every frame.** `need-glow` animated `box-shadow` on every unanswered row, which
  repainted them (and the lenses near them) continuously. It is now a `::after` whose opacity breathes, on the
  compositor. It also lost to the Liquid grooves' `box-shadow !important`, which is why Open location and Draw
  on liquidity had no glow while News did.
- **The check-in window animated its width** (544 → 1376 px) on the Morning/Plan switch: the whole plan builder
  laid out again each frame and every lens in it resized. It now takes its width in one step under the fade.
- **Colour fringes only on big glass** (min side ≥ 72 px). On a button the split is under half a pixel, and it
  tripled the filter (three displacements, three matrices, two composites). No blur pass when there is no frost.

Consistency: MultiSegmented is a groove with a lens per pick; the check-in tabs are a groove; placeholder rows
("Pick a side first") are grooves; the Filters panel's rows are grooves with lens picks (`[data-filter-pill]`).
Accents: 24 named swatches (`ACCENT_NAMES`), deep ones for light themes and light ones for dark themes.

## Windows frost while you work in them

A window's own displacement is an SVG filter over its whole area, run on the CPU, and it is redrawn on
every frame anything inside the window changes. On the New trade window that was most of each keystroke
and tap (about 3x the input delay, measured with the Event Timing API). With focus anywhere inside a window
(`:focus-within` on `[data-sheet]`, dialogs and the settings window) it keeps its frost and tint and drops
only the bend at its rim; its buttons and pills keep theirs. It lands bending, and bends again once focus
leaves it.

## The New trade window drops like a menu (after 3.4.266)

The corner zoom of 3.4.265–266 is gone. You picked the "Discuss these trades with Claude" menu as the
motion to keep, so New trade now uses that exact drop (`MENU`): a droplet pops out of the New trade
button and swells into the window, then closes back into the button (`CLOSE`). Only one thing differs
from a menu. The window's contents scale evenly ('window' riders), so text is never squashed while it
settles. `openNewTrade` / `closeNewTrade` in `lib/glass/dropPlayer.ts`; a unit test pins `motion: MENU`.

A close can no longer strand the app on /new:
- A flight cancelled from outside now counts as done.
- Closing gives up waiting after 900 ms and moves anyway.
- The closing layer stops taking clicks.
- If the address is ever on /new with no window, New trade goes back underneath and opens it again.

e2e covers three open/close rounds and that lost state.

## Every menu drops out of its button

Do not lose this again: `tests/glass.test.mts` fails if a file draws a popup menu (`role="menu"`,
`role="listbox"`, a `kind="menu"` button) without `useGlassDrop`, and an e2e check opens Filters,
Cards, the theme grid and Discuss with Claude and expects each to arrive as a drop. Panels a menu
button opens in place (Filters, Dashboard → Cards) use `DropReveal` (components/ui/Motion): the page
pushes down as before while the card itself drops out of the button.

The account menu was the only menu wired to `useGlassDrop(open, {kind: 'menu'})`,
which is why it alone had the liquid drop. The hook is one line per menu, so it now
also drives the bell (Reminders), the "Discuss with Claude" export menu, the board's
More menu and the focus picker. Each gets the menu tint (`--lg-menu-tint`) so text
stays readable over busy pages. The account menu itself is gone: the title bar is
now pinned in the root layout, and Trades keeps its account choice in its own filters.

## A panel never scrolls itself

The glass is a layer inside the panel (`::before`). A panel that scrolls carries that layer away with its words and
shows a clear foot. So the panel holds still and a box inside it scrolls (`data-window-scroll`; Overlay does it for
every window, and the trade panel, the dropdown lists and the focus menu do the same). Better still, a window fits:
wider before longer.

Panels drawn without the card class (Replay, Cold Read, a strategy's boxes) use `--panel`: as solid as a card (92%)
over a wallpaper, the plain fill without one.

## Bending while it scrolls

Text and glass sliding apart in Settings (17 Dec) was first blamed on the lens filter, and lenses were frosted
during a scroll. Measured frame by frame, the tear was the same with the frost as without it, and plain previews
tore too: the browser moved the composited layers at once and repainted the text a frame later. The box a lens
scrolls in is now marked (`data-lg-scroller`, LiquidEngine) and composited whole (`will-change: scroll-position`):
no torn frames at 100% and 125%, and the lenses bend live throughout.

## Glass rules

1. Glass is for controls that float above content: the tabs, a strip of controls, the main button, windows, menus.
2. Cards, lists, tables, charts and text are calm surfaces: a near-solid fill and a soft edge, no blur, no bending.
3. No glass on glass. A group of controls shares one strip (`components/glass/GlassStrip.tsx`) and lies flat on it.
4. At most six pieces on a screen at rest. New trade is the one tinted button.
5. Where there are numbers, reading comes first.
6. Nothing that holds glass may have its own frost, filter, opacity, mask or blend mode (an e2e check walks every screen).
7. Another program in front (`html[data-away]`): the lit rims step back.

8. A window's words sit on a calm ground: 60% of `--bg-raised` over the sheet's own 62%, so 85% solid, ending softly before
   the rim (`.lg-read::after`). Everything inside a window is drawn: no pill, thumb or button in one is a lens.

9. A control inside a page's card is drawn too (`inCard`, LiquidEngine). Menus and pickers sit on the same ground as windows.
10. The daily welcome keeps two pieces: the big pane and Start trading.

Applied to every screen, window, menu, Settings page and the daily welcome.

## The glass kit

`lib/glass/kit/glass.js` and `glass.css` are the kit's own files, version 2. They are never edited: a new version replaces both.
`lib/glass/kitSurface.ts` puts it on every piece of glass: bars and strips, single toolbar buttons, New trade, the tab pills, windows,
menus, the daily welcome and the payout. `LiquidEngine` still decides which pieces are glass, and when (the setting, the level, the
theme). Only the Glass Lab and the Motion Lab keep the app's own lens, because tuning it is what they are for.

- Numbers: bars and buttons take the kit's defaults; a window is depth 46, bezel 38, blur 18; a menu (under 460px wide) depth 22,
  bezel 14, blur 14, because its rows run close to its edge; a pill is the kit's thumb.
- Change a fill only through `--lg-fill`: bars 20 to 25%, windows and menus 62%, the welcome's pane 50%, New trade its tint.
- The app's own lens rules are written `[data-lg-on]:where(:not(.lg))`, so they never draw on the kit's pieces.
  Only the two labs still use them (`GlassSurface` in `lib/glass/client.ts`, `maps.ts`): what styled the bars, strips, windows and
  the welcome with that lens is gone.
- The kit's `position` and `border-radius` have no priority, but the app's utility classes sit in a layer and lose to them.
  Whatever becomes a kit piece states both in `globals.css`.
- A tab pill is glass only while it moves (`TitleBar`, `LensPill`). The tabs stay links, so the kit's switch (radio buttons) is not used, only its lens.
- Settings: the names sit on the glass past the 38px bezel, the options on a solid panel, and nothing inside is glass.
- A window in flight or being typed in is frost alone; its lens is built (30 to 100 ms) and forms once it has landed.
- The page behind a window is only lightly washed (`--lg-scrim`, `--capture-wash`): a rim over fog has nothing to bend.
- To run the doctor or the stripes, expose the kit for the moment (`window.glassKit = kit` in `loadKit`) and take it out again.
- Done means: `stripes()` visibly curl at every rim, `glassDoctor()` says `ok: true`, and you have looked at the picture. The doctor
  does not notice a window that is off its place.
- A screenshot cropped to a small piece loses the lens: take the whole page and crop it.

## Three levels (cards join the glass)

1. **Clear glass**: the kit. Bars, the main button, the tab pill, windows, menus. It bends.
2. **Card**: `.lg-card`. Blurred wallpaper under a soft tint, a lit rim, no bending. One level: never a card in a card.
3. **Inset**: `.lg-inset`. A box inside a card, drawn as a dip.

`lib/glass/kit/glass-cards.css` is not edited. `app/globals.css` ("THE CARDS") gives each theme its values, keeps Classic and
Solid as they were, and gives Smoke its own grey. Inside a card `--text-dim`, `--glass-fill`, `--panel` and the win and loss
colours resolve to the card's own, so a component needs no second version.

Contrast is measured on real pixels: a picture with the text hidden, then each text's colour against the lightest and darkest
of what lies behind it. 4.5:1 is the floor.

## Cards are drawn, not blurred live

A card's look is the same, but no card has a `backdrop-filter` of its own any more. Twenty or more live blurs, about six
screenfuls, were done again on every frame anything moved, and a card inside a fading screen had nothing to blur, so it
went clear and then solid on every tab switch. `lib/glass/cardGlass.ts` blurs the wallpaper once, at a sixteenth of its
size, and each `.lg-card` and page track shows its piece on a small canvas (`[data-card-glass]`, first child, marked
`[data-drawn]`). Without the engine (Classic, Solid, high contrast) the old rules stand.

Three habits that keep it fast:

- Live glass is for the bars, buttons and windows. A new card needs nothing: the engine finds it.
- Nothing with glass in it fades. `lib/nav.ts` (`fadeParts`) fades the pieces round the glass, and each glass by itself.
- No animation runs for good over or under a window: each frame of it redraws that window's lens. Pings and glows end.

## The big windows are a picture (after 3.4.326)

New trade and Settings were slow on any graphics card. A lens is a `feImage` map, and the browser hands that map over
uncompressed, four times, with every frame it submits: about 29 MB a frame for New trade. The card was never the limit.

- **Maps are small.** `lib/glass/smallMap.ts` swaps the kit's map for one a quarter as wide and high (16 times less to
  hand over). The kit's files are not touched.
- **New trade and Settings have no live lens in the desktop app.** `lib/glass/windowPicture.ts` asks Electron for one
  picture of the page (`signature:page-picture`: this window only, in memory, never written or sent), bends and frosts it
  once in WebGL with the kit's own curve, and only moves it after that. The pills inside stay live and bend the picture.
- The picture is asked for as the pointer reaches the button, and again on the press. If it is late, the last one stands
  in when the page still looks the same (`pageKey`). With neither, the window has the live lens.
- Any other big window (460px and wider) has it too when a toolbar's window button opened it (`OPENS_BIG`, dropPlayer).
- No solid sheet under the picture to spare the page behind it: the browser then has no page ready where the window was a
  moment ago, and dark patches show at its edge while it flies.
- While it waits for its picture a window is moved out of sight, never made invisible: that is inherited, and styles all of it again.
- A rule on `html` for an open window names what it means. One ending in `*` has the whole app styled again.
- Theme, wallpaper, window size or a lost graphics context make the picture stale: the live lens takes over until closing.
- `html[data-holding]` stops the wallpaper from the press until the window is up, so the picture and the page agree.
- A window never loses its frost while a pill slides in it: `:has([data-lg-on]):not(.lg-sheet)`.
- `kit.light()` follows the pointer on everything but windows. Their light does not move, yet each was restyled with
  every mouse move.
- Settings, Updates, seven clicks on the version: the **Performance** page (`components/settings/PerformancePage.tsx`,
  `lib/glass/perf.ts`). It times the two windows, compares picture, live and the old way, and switches parts off.

To measure a change here, compare opening, resting, mouse, clicking and closing with the old glass and with none at all.
Close to none is the bar. Software drawing on a build machine shows the order of things, not a real card's figures.

## Everything stretches out of what was pressed

New trade's opening (`lib/glass/stretch.ts`) is now every window's and menu's: what was pressed becomes the window, one shape
from the first frame to the last, and it goes back the same way. Menus take 0.22 s to their size and 0.18 s to close, small
dialogs 0.28 and 0.26, windows 0.36 and 0.34 (`PACES`).

- **What it comes out of** is the button pressed, what has the focus for Enter and the arrows, or the button a shortcut
  stands for (S, L, T, M, P: `KEY_BUTTON` in `dropPlayer.ts`). With none of those (`?`, G, one that opens by itself) it grows
  from its own middle, from 60% of its size, and fades in where it is drawn from a picture.
- **Live glass** (menus, dialogs without a picture) keeps the frost it flew with. A menu's is light, and scaled down with it
  hides nothing, so it is nearly solid while small (`--fly-solid`).
- **A list that arrives on the way** changes the size it grows to, mid-flight (`follow`).
- Only where the graphics card carries a flight (`lib/glass/power`). Elsewhere, and with `signature:new-trade-opening` set to
  `drop` for New trade, it is the one drop as before.
