# Replay data

The bars behind the Replay: 1-minute candles of Dukascopy's **US Tech 100 CFD** (`usatechidxusd`), bid side,
no volume, no spread. Close to NQ, **not** NQ futures — every screen that draws them says so.

## Getting them (rule 10: Signature downloads nothing)

The trader runs the script from the source folder:

```
npm run fetch-bars -- --year 2025 --data "<journal folder>"
```

`--data` pointing at the journal folder puts the bars straight where the app reads them. Any other folder
works too: Settings → Replay data → **Import a folder…** copies it in. Dukascopy answers too many requests
with HTTP 429; the script waits (60 s, 2 min, 5 min) and stops cleanly, and a re-run continues where it
stopped. The spike measured about 16 KB downloaded and 75 KB stored per day.

## On disk

`<journal>/bars/usatechidxusd/m1/YYYY/YYYY-MM-DD.csv` — one UTC day per file, header `t,o,h,l,c`, `t` the
minute's start in UTC ms. `manifest.json` beside it records the source, the label and the holidays (days
the fetch found empty). `index.json` caches each file's counts for the Settings summary (keyed by size and
modification time; safe to delete).

The files are **never rewritten** by the app. They are market data, not the journal: not in `journal.db`,
the daily backups, the second-folder zip or the export, and they can always be fetched again. No migration,
no export version change.

## Reading them (`lib/bars/bars.ts`, pure and tested)

- **Padding.** Dukascopy fills shut hours (the daily pause, after the Friday close, Sunday before the
  open) with flat bars carrying the last close forward. Runs of 5 or more flat bars (open = high = low =
  close) at the carried price are left out when read. No clock rules, so daylight saving (the close moves
  from 21:15 to 20:15 UTC), early closes and holidays need no special cases. A single quiet minute stays.
- **Trading day.** As futures count it: 18:00 New York the evening before to 17:00 New York. Monday's
  starts on Sunday evening, so it needs Sunday's file.
- **Timeframes.** 1m, 5m, 15m, 1H on the clock; **4H anchored to 18:00 New York** (18, 22, 02, 06, 10,
  14), in winter and summer. A candle the market shut part-way through stays short, never filled.
- **Time shown.** On the trader's clock (`lib/traderZone.ts`): the chart gets bars shifted onto it and is
  told UTC.

## Drawing them

`components/bars/BarsChart.tsx` (KLineChart). Used only by the new Replay screens and the Settings preview;
the trade page's own chart (`TradeChart`) is untouched.
