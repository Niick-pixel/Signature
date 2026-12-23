# Signature — rules for every session

Signature is a local trading journal (Next.js App Router + `node:sqlite`, packaged
as an Electron desktop app) for one trader: NQ/MNQ, DodgysDD's iFVG model.

## Product rules (non-negotiable)

1. **Logged after close.** Trades are logged after they close. No flow may require
   logging before entry. An optional one-click "Lock grade" is fine.
2. **No price inputs.** No entry/stop/target price fields — the screenshot shows
   them. Use tap-chips, dropdowns and small sliders.
3. **Backtests start dated.** A new backtest gets a date (now, editable) so it counts on
   the calendar, the Dashboard and Stats; "No date" stays one click away and is never
   required. Old undated backtests stay undated. (Changed at the trader's request,
   November 2026 — it used to be "backtests have no dates".)
4. **Always available.** Stage, outcome, R, lesson and screenshots are available on
   every account type.
5. **No biased defaults.** Checklist, grade, "followed rules", HTF bias, outcome,
   target and opposing swings all start empty.
6. **No signals.** No setup signals, no "take this trade" suggestions, no
   auto-graded entries. Context and honest stats only.
7. **No rule-breaking on small samples.** Never recommend breaking a written rule
   based on a small sample (the Edge Engine's claim tiers decide what is
   Confirmed).
8. **Design language.** Minimal, Apple-like, liquid glass, soft glowing borders,
   spring animations. No new visual style. Per-widget and per-board customization
   on your board (Analytics → Overview) changes design tokens only (accent, radius, glass,
   density, glow, theme, font scale) — never the app's visual language.
9. **Additive migrations only.** Never drop or rename columns. Old trades must
   open, edit and export unchanged. Bump the export `version`
   (`app/api/export/route.ts`) when fields change.
10. **Fully local.** No cloud, no telemetry, no external AI calls.
11. **Rubric families.** Legacy-rubric data (rubric ≤ 4) is frozen. Rubric-dependent
    stats run on one rubric family at a time and never mix legacy and v2 trades.
    Unset decision fields stay null — never imputed. (`rubricFamily` in
    `lib/decision.ts`; docs/edge-engine.md §64–70.) The Path is the exception: its
    "current rubric" counts the checklist rubric (3) and v2 together, a running total that
    a new rubric adds to, never restarts (`PATH_CURRENT_RUBRICS` in `lib/path.ts`).

Also from earlier sessions:

- A journal, not a gatekeeper: contradictions are flagged, never blocked.
- Never colour an effect green if it rewards breaking a rule.
- `./data` is gitignored — never commit trades or screenshots.
- No model identifiers in commits or code.

## Working in this repo

- Typecheck: `npx tsc --noEmit` · Tests: `npm test` (node:test + tsx) · Build: `npm run build`.
- Lint: `npm run lint` (ESLint flat config, `eslint.config.mjs`). 0 errors required; React Compiler rules are warnings.
- Run against a copy of a journal: `SIGNATURE_DATA_DIR=/path/to/copy npx next start -p 3312`.
- Today's date is `localDay()` (lib/day.ts), never `toISOString().slice(0, 10)`.
- Wall clock ↔ UTC/New York goes through `lib/traderZone.ts` (the computer's own zone). Tests pin UTC−6 (tests/setup.mts).
- Rows from `node:sqlite` have a null prototype: copy them (`{ ...row }`) before passing to a client component.
- Analytics is one page: Overview is your editable board of widgets (`lib/dashboard/`,
  `components/dashboard/stats/`, `db/statsBoard.ts`; see "Dashboard" in `docs/edge-engine.md`),
  the other six tabs are fixed boards to read (`lib/dashboard/hub.ts`). `/stats` only forwards there. Widgets are views over
  `lib/edge/` — never put statistics in a widget. The engine (`lib/edge/`, `db/statsEngine.ts`)
  is correct and tested: report bugs there rather than rewriting it.
- New stats ship as widgets in the registry (`lib/dashboard/catalog.ts`), each with a pure,
  tested `select` and a designed too-early state (`minTrades`).
- Customization changes tokens, never the honesty rules: the "mixed" chip can't be hidden;
  n and the interval can move to a tooltip but never leave a number that claims; semantic
  colours follow meaning whatever the accent; evidence chips appear at every size; no widget
  suggests a trade or breaking a written rule.
- Stats starts with one board (`DEFAULT_BOARDS`); widgets are ranked by usefulness (`TIER`) and a stack holds at most 5 (`MAX_STACK`).
- The morning prep (`lib/prep.ts`, `docs/morning-prep.md`) ends in written plans; the decisions plan match, the plan
  grade and the stop rule read (`draw.side`, `liquidity.wait`, `draw.target`, `session.stop`…) are derived from them —
  keep those keys.
- Navigation is a setting (top tabs or a side rail, `components/shell/SideRail`). With the rail, each tab's header
  lives in the title bar: a page renders `<InTitleBar merged={<MergedHeader …/>} inline={…} />`
  (`components/shell/TitleSlot`). A new tab page does the same.
- Saved boards are versioned (`LAYOUT_SCHEMA`, `lib/dashboard/schema.ts`): never break a
  user's layout — migrate it (`WIDGET_RENAMES` for a renamed widget).
- Glass is the kit in `lib/glass/kit/` (never edited; `lib/glass/kitSurface.ts` applies it, `docs/liquid-glass.md` explains it).
  Three levels, never mixed:
  1. **Clear glass** (the kit, it bends): only what floats above content — bars, the main button, the moving tab pill, windows, menus.
  2. **Cards** `.lg-card` (`lib/glass/kit/glass-cards.css`, never edited; this app's values are in `app/globals.css`, "THE CARDS"):
     soft frosted, in the wallpaper's colour, never bent. Never a card in a card. Hover lights the rim, nothing jumps.
  3. **Boxes in a card** `.lg-inset`: a dip in the same glass. No shadow, no blur, no white fill.
  - In a card green and red mean money only. Tracks use `--card-track`; charts have no background of their own.
  - Text on a card keeps 4.5:1 on every wallpaper, light and dark.
  - Never glass on glass; controls inside a window are plain fills. At most six pieces visible; New trade is the one tinted one.
  - Change a fill only through `--lg-fill` (10 to 30%, up to 65% for a window with text). No other background, border or shadow on it.
  - No parent of a glass element may have a filter, backdrop-filter, opacity, mask, clip-path or blend mode.
  - Glass needs something behind it to bend. It is done when stripes behind it visibly curl at the rim and `glassDoctor()`
    says ok, and you have looked at the picture.
