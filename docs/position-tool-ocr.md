# Reading the position tool off a snapshot

On the trade page of a Live, Demo, Eval or Funded trade with a screenshot, a new section at the foot
(**Read the position tool**) reads TradingView's Long/Short Position tool off the snapshot and offers
what it found as chips. Nothing is written until a chip, or **Use all**, is tapped; each tap is one
row in the trade's history (`trade_edits`, "read from the snapshot"). Backtests don't get the section.

Everything runs on this machine (rule 10): `sharp` for the pixels, Tesseract.js with the English data
from `@tesseract.js-data/eng` in node_modules. The standalone build carries both (`next.config.ts`,
`serverExternalPackages` and `outputFileTracingIncludes`). `SIGNATURE_TESSDATA` can point elsewhere.

## How it reads (`lib/ocr/tvPosition.ts` pure and tested; `lib/ocr/run.ts` the I/O)

1. **The axes.** Tesseract reads every price-shaped word on a doubled grey copy. Words whose right
   edges line up form an axis; a Theil–Sen line (median of pairwise slopes) through them gives
   price per pixel, so a stray or misread label cannot tilt it.
2. **The tags.** In each axis column, rows where one tag colour holds: teal = target, grey = entry,
   orange = stop (the live-price cyan and the countdown are left out).
3. **The digits.** Each tag is "unmixed" against its own fill (white digits → ink, everything else
   paper), enlarged three ways and read three times. A reading counts only if it sits where the tag
   sits on the axis (within ~4 px); the readings then vote. No agreement → blank, never a guess.
4. **Panes.** With two panes the same prices must agree, or that price is left blank with a note.
5. **The box label** ("Open/Closed PnL, Qty, Risk/reward ratio") is read three ways and voted field
   by field. Its ratio checks the three prices.

## What is offered

| Chip | From | Note |
|---|---|---|
| Entry, Stop, Target | the axis tags | "Already on the trade", "Tap to use" or "Tap to replace …" |
| Size | the label's Qty | |
| P&L | the label, **closed only** | an open P&L is not a result (rule 1); never part of **Use all** — the tool's figure comes from its own risk settings |

Direction is never changed from a picture; a mismatch is shown.

## Accuracy so far

On five real snapshots (two panes each, 1m and 5m): 15 of 15 prices right, none wrong. The R:R check
confirmed 4 of 5 (the fifth's label sat under candles). A test can run on your own snapshots:
`SIGNATURE_OCR_SAMPLES=<folder with truth.json> npm test` (skipped otherwise; the images stay out of the repo).

## For the best reads

- Turn on **Always show stats** in the tool's settings, so its label is in the snapshot.
- Full-resolution snapshots read better than downscaled ones; tags must be on screen (a stop
  scrolled off the axis can't be read, and is left blank).
